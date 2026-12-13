// Les textes des ecrans, changes par le super-admin (2026-12-12).
//
// **Le code garde les textes d'origine** (fr.json, en.json, dans le web).
// Ici ne vivent que les remplacements : le web les lit au demarrage, avec les
// parametres publics, et les affiche a la place des textes d'origine.
//
// **Rien ne s'efface.** Chaque publication ajoute une version ; la derniere
// version d'un texte dans une langue est celle en service. Remettre le texte
// d'origine, c'est publier une version sans valeur. L'historique entier se
// relit, et une ancienne version se republie.
//
// **Les regles sont celles de l'ecran** (`erreurTexteSite`, partagees) : un
// texte vide, une balise, un texte trop long pour sa place, une valeur
// `{{numero}}` perdue sont refuses ici aussi.
//
// Le journal d'audit trace chaque publication (`auditRequest`, sur le PUT).
import { Prisma } from '../config/generated/client/client';
import {
  CLE_TEXTE_SITE, CLE_TEXTE_SITE_MAX, LANGUES_TEXTES_SITE, TEXTE_LONG_MAX, erreurTexteSite, estTexteRiche,
} from '@baobaoheath/shared-types';
import type { ErreurTexteSite, PublierTexteSiteDto, TexteSiteVersionView, TextesSiteView } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { ConflictError, ValidationError } from '../utils/app-error';
import { cacheDel, withCache } from '../utils/cache';

const CACHE_KEY = 'textes-site:publics';
const CACHE_TTL_SECONDES = 300;

/** Le message montre a l'admin quand un texte est refuse. */
export function messageErreurTexte(e: ErreurTexteSite): string {
  switch (e.code) {
    case 'VIDE': return 'Le texte est vide. Pour revenir au texte d’origine, utilisez « Remettre le texte d’origine ».';
    case 'BALISE': return 'Le texte contient une balise (< >) : écrivez du texte simple.';
    case 'TROP_LONG': return `Le texte est trop long pour sa place : ${e.max} caractères au plus.`;
    case 'VALEUR_MANQUANTE': return `Gardez ${e.valeurs.map((v) => `{{${v}}}`).join(', ')} : l’écran y met une valeur.`;
    case 'VALEUR_INCONNUE': return `${e.valeurs.map((v) => `{{${v}}}`).join(', ')} n’existe pas pour ce texte : retirez-le.`;
    case 'LIEN_INTERDIT': return `Lien refusé : ${e.liens.join(', ')}. Seuls https://, un e-mail, un téléphone ou une page du site sont acceptés.`;
  }
}

/** Les textes en service, par langue. Lu par tout visiteur, au demarrage. */
export async function textesEnService(): Promise<TextesSiteView> {
  return withCache(CACHE_KEY, CACHE_TTL_SECONDES, async () => {
    const lignes = await prisma.texteSite.findMany({
      orderBy: [{ cle: 'asc' }, { langue: 'asc' }, { version: 'desc' }],
      distinct: ['cle', 'langue'],
      select: { cle: true, langue: true, valeur: true },
    });
    const textes: TextesSiteView = { fr: {}, en: {} };
    for (const l of lignes) {
      if (l.valeur !== null && (l.langue === 'fr' || l.langue === 'en')) textes[l.langue][l.cle] = l.valeur;
    }
    return textes;
  });
}

type Ligne = Prisma.TexteSiteGetPayload<{ include: { publiePar: { select: { prenom: true; nom: true } } } }>;

function vue(l: Ligne): TexteSiteVersionView {
  return {
    cle: l.cle,
    langue: l.langue as 'fr' | 'en',
    version: l.version,
    valeur: l.valeur,
    origine: l.origine,
    publieLe: l.publieLe.toISOString(),
    publiePar: l.publiePar ? `${l.publiePar.prenom} ${l.publiePar.nom}`.trim() : null,
  };
}

const AVEC_AUTEUR = { publiePar: { select: { prenom: true, nom: true } } } as const;

/** Pour l'ecran du super-admin : la version en service de chaque texte deja change. */
export async function versionsEnService(): Promise<TexteSiteVersionView[]> {
  const lignes = await prisma.texteSite.findMany({
    orderBy: [{ cle: 'asc' }, { langue: 'asc' }, { version: 'desc' }],
    distinct: ['cle', 'langue'],
    include: AVEC_AUTEUR,
  });
  return lignes.map(vue);
}

function exigerCle(cle: string, langue: string): void {
  if (cle.length > CLE_TEXTE_SITE_MAX || !CLE_TEXTE_SITE.test(cle)) throw new ValidationError('Nom de texte invalide.');
  if (!(LANGUES_TEXTES_SITE as readonly string[]).includes(langue)) throw new ValidationError('Langue invalide.');
}

/** Toutes les versions d'un texte dans une langue, la plus recente d'abord. */
export async function historique(cle: string, langue: string): Promise<TexteSiteVersionView[]> {
  exigerCle(cle, langue);
  const lignes = await prisma.texteSite.findMany({
    where: { cle, langue },
    orderBy: { version: 'desc' },
    include: AVEC_AUTEUR,
  });
  return lignes.map(vue);
}

/**
 * Publier un texte, ou remettre celui d'origine (`valeur: null`).
 *
 * Deux publications du meme texte au meme instant : la seconde se heurte a
 * l'unicite (cle, langue, version) et doit recharger ; aucune n'ecrase
 * l'autre en silence.
 */
export async function publier(userId: string, dto: PublierTexteSiteDto): Promise<TexteSiteVersionView> {
  exigerCle(dto.cle, dto.langue);
  const origine = dto.origine;
  if (!origine.trim() || origine.length > TEXTE_LONG_MAX) throw new ValidationError("Texte d'origine invalide.");

  let valeur: string | null = null;
  if (dto.valeur !== null) {
    // Lot B : les textes longs des pages publiques acceptent la mise en forme.
    const erreur = erreurTexteSite(origine, dto.valeur, estTexteRiche(dto.cle));
    if (erreur) throw new ValidationError(messageErreurTexte(erreur));
    valeur = dto.valeur.trim();
  }

  const derniere = await prisma.texteSite.findFirst({
    where: { cle: dto.cle, langue: dto.langue },
    orderBy: { version: 'desc' },
    select: { version: true, valeur: true },
  });
  // Rien a remettre : le texte d'origine est deja en service.
  if (valeur === null && (!derniere || derniere.valeur === null)) {
    throw new ValidationError("Ce texte est déjà le texte d'origine.");
  }
  if (derniere && derniere.valeur === valeur) throw new ValidationError('Ce texte est déjà publié.');

  try {
    const ligne = await prisma.texteSite.create({
      data: {
        cle: dto.cle, langue: dto.langue, version: (derniere?.version ?? 0) + 1,
        valeur, origine, idPubliePar: userId,
      },
      include: AVEC_AUTEUR,
    });
    await cacheDel(CACHE_KEY);
    return vue(ligne);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new ConflictError('Ce texte vient d’être publié par quelqu’un d’autre : rechargez la page.');
    }
    throw e;
  }
}
