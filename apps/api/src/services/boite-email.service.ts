// La boite de la structure par courriel (messagerie, lot 4, 2026-12-05).
//
// **L'adresse.** Chaque structure recoit une adresse sur un sous-domaine de la
// plateforme (BOITE_DOMAINE, dont les MX menent a Brevo) : la partie avant
// l'arobase est proposee a partir de son nom, et le responsable peut la
// changer une fois. Sans BOITE_DOMAINE, personne n'a d'adresse.
//
// **La reception.** Brevo recoit le courriel, l'analyse, et le transmet a
// l'API en JSON (« Inbound parsing »), avec l'en-tete secret
// BREVO_ENTRANT_SECRET. Le courriel entre dans la boite de la structure par le
// meme depot que le formulaire public : memes plafonds, meme cloche, meme
// alerte sans le texte.
//
// **Ce qui est ecarte, sans bruit** : le pourriel (note de Brevo), les
// reponses automatiques (absences, accuses : elles se renverraient sans fin),
// ce qui vient du domaine de la boite lui-meme, un courriel deja recu (meme
// Message-ID), et ce qui est adresse a une adresse inconnue.
//
// **Ce qui n'est pas repris** : le HTML (le texte seul est garde, et
// s'affiche en texte brut) et les pieces jointes (leur nombre seulement :
// un fichier venu de n'importe qui n'entre pas dans la plateforme).
import { createHash, timingSafeEqual } from 'crypto';

import { MESSAGE_STRUCTURE_LONGUEUR_MAX } from '@baobaoheath/shared-types';

import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, ValidationError } from '../utils/app-error';
import { deposer, structureOuverte } from './boite-structure.service';
import { estResponsable, membre, structureDuMembre } from './apparence.service';

/** Au-dela de cette note de pourriel (rspamd, chez Brevo), le courriel est ecarte. */
export const SEUIL_POURRIEL = 5;

/** Les adresses qu'aucune structure ne prend : elles ont un sens pour les serveurs de courriel. */
const RESERVEES = new Set([
  'admin', 'administrateur', 'abuse', 'postmaster', 'hostmaster', 'webmaster', 'root', 'noreply', 'no-reply',
  'mailer-daemon', 'support', 'securite', 'security', 'contact', 'info', 'omnicare', 'keneya', 'plateforme',
]);

/** Deux a quarante caracteres : lettres, chiffres, tirets, ni au debut ni a la fin. */
const FORME_ADRESSE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export function domaineBoite(): string | null {
  return env.BOITE_DOMAINE?.trim().toLowerCase() || null;
}

export function adresseComplete(locale: string): string {
  return `${locale}@${domaineBoite()}`;
}

/** Vrai si l'adresse est une boite de la plateforme : un courriel qui y part revient dans une boite. */
export function estAdresseDeBoite(adresse: string | null | undefined): boolean {
  const domaine = domaineBoite();
  return !!domaine && !!adresse && adresse.trim().toLowerCase().endsWith(`@${domaine}`);
}

/** « Clinique Sainte-Thérèse » -> « clinique-sainte-therese ». */
export function adresseDepuisNom(nom: string): string {
  const base = nom
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36)
    .replace(/-+$/g, '');
  return base.length >= 2 && !RESERVEES.has(base) ? base : `structure-${base || 'x'}`.slice(0, 36);
}

export function verifierAdresse(locale: string): string {
  const a = locale.trim().toLowerCase();
  if (a.length < 2 || !FORME_ADRESSE.test(a) || a.includes('--')) {
    throw new ValidationError("Une adresse tient en 2 a 40 caracteres : lettres sans accent, chiffres et tirets, sans tiret au debut ni a la fin");
  }
  if (RESERVEES.has(a)) throw new ValidationError('Cette adresse est reservee : choisissez-en une autre');
  return a;
}

/**
 * L'adresse de la structure (la partie avant l'arobase), attribuee a la
 * premiere ouverture de sa boite. `null` si la plateforme n'en distribue pas.
 */
export async function adresseDeLaStructure(idStructure: string): Promise<string | null> {
  if (!domaineBoite()) return null;
  const s = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { nom: true, adresseBoite: true } });
  if (!s) return null;
  if (s.adresseBoite) return s.adresseBoite;
  const base = adresseDepuisNom(s.nom);
  for (let i = 1; i <= 50; i++) {
    const candidate = i === 1 ? base : `${base.slice(0, 36)}-${i}`;
    try {
      const { count } = await prisma.structureSante.updateMany({ where: { id: idStructure, adresseBoite: null }, data: { adresseBoite: candidate } });
      if (count === 1) return candidate;
      // La notre a ete attribuee entre-temps (deux onglets) : on la relit.
      const relue = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { adresseBoite: true } });
      return relue?.adresseBoite ?? null;
    } catch (e) {
      // P2002 : prise par une autre structure ; on essaie la suivante.
      if ((e as { code?: string }).code !== 'P2002') throw e;
    }
  }
  logger.error('[BOITE] aucune adresse libre', { idStructure });
  return null;
}

/** Le responsable change l'adresse de sa structure, une seule fois. */
export async function changerAdresse(user: JwtPayload, locale: string): Promise<string> {
  if (!domaineBoite()) throw new ForbiddenError("La plateforme ne distribue pas encore d'adresses de courriel");
  const m = await membre(user.userId);
  const idStructure = structureDuMembre(m);
  if (!idStructure || !estResponsable(m)) {
    throw new ForbiddenError("Seul le responsable de la structure choisit son adresse");
  }
  const actuelle = await adresseDeLaStructure(idStructure);
  const s = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { adresseBoiteModifieeLe: true } });
  if (s?.adresseBoiteModifieeLe) throw new ForbiddenError("L'adresse a deja ete changee une fois : elle ne change plus");
  const nouvelle = verifierAdresse(locale);
  if (nouvelle === actuelle) return adresseComplete(nouvelle);
  try {
    await prisma.structureSante.update({
      where: { id: idStructure },
      data: { adresseBoite: nouvelle, adresseBoiteModifieeLe: new Date() },
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') throw new ConflictError('Cette adresse est deja prise');
    throw e;
  }
  await prisma.journalAudit.create({
    data: {
      action: 'BOITE_STRUCTURE_ADRESSE', ressource: 'structures', idRessource: idStructure,
      idUtilisateur: user.userId, metadonnees: { avant: actuelle, apres: nouvelle },
    },
  }).catch((e) => logger.error('[BOITE] journal du changement d adresse', { erreur: (e as Error).message }));
  return adresseComplete(nouvelle);
}

// ── La reception ────────────────────────────────────────────────────────

/** Le secret de Brevo, compare en temps constant. Sans secret configure, rien ne passe. */
export function secretValide(recu: string | undefined): boolean {
  const attendu = env.BREVO_ENTRANT_SECRET?.trim();
  if (!attendu || attendu.length < 24 || !recu) return false;
  const a = createHash('sha256').update(recu.trim()).digest();
  const b = createHash('sha256').update(attendu).digest();
  return timingSafeEqual(a, b);
}

type Boite = { Address?: string | null; Name?: string | null };
export interface CourrielEntrant {
  MessageId?: string | null;
  From?: Boite | null;
  ReplyTo?: Boite | null;
  To?: Boite[] | null;
  Cc?: Boite[] | null;
  Recipients?: (string | Boite)[] | null;
  Subject?: string | null;
  RawTextBody?: string | null;
  RawHtmlBody?: string | null;
  ExtractedMarkdownMessage?: string | null;
  SpamScore?: number | null;
  Spam?: { Score?: number | null } | null;
  Attachments?: unknown[] | null;
  Headers?: Record<string, string | string[]> | null;
}

const ADRESSE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function adresseValide(a: string | null | undefined): string | null {
  const v = a?.trim().toLowerCase();
  return v && v.length <= 160 && ADRESSE.test(v) ? v : null;
}

function entete(h: CourrielEntrant['Headers'], nom: string): string | null {
  if (!h) return null;
  const cle = Object.keys(h).find((k) => k.toLowerCase() === nom.toLowerCase());
  const v = cle ? h[cle] : undefined;
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

/** Le texte seul : jamais le HTML, qui ne s'affiche nulle part dans la plateforme. */
export function texteDuCourriel(c: CourrielEntrant): string {
  const candidats = [c.ExtractedMarkdownMessage, c.RawTextBody, c.RawHtmlBody ? htmlVersTexte(c.RawHtmlBody) : null];
  const texte = (candidats.find((t) => t && t.trim().length > 0) ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (texte.length <= MESSAGE_STRUCTURE_LONGUEUR_MAX) return texte;
  return `${texte.slice(0, MESSAGE_STRUCTURE_LONGUEUR_MAX - 30).trimEnd()}\n\n[… message raccourci]`;
}

export function htmlVersTexte(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n');
}

/** Les adresses de la boite visees par le courriel : la partie avant l'arobase. */
function adressesVisees(c: CourrielEntrant, domaine: string): string[] {
  const toutes = [
    ...(c.To ?? []).map((b) => b?.Address),
    ...(c.Cc ?? []).map((b) => b?.Address),
    ...(c.Recipients ?? []).map((r) => (typeof r === 'string' ? r : r?.Address)),
  ];
  const locales = new Set<string>();
  for (const a of toutes) {
    const v = adresseValide(a);
    if (v && v.endsWith(`@${domaine}`)) locales.add(v.slice(0, -(domaine.length + 1)));
  }
  return [...locales];
}

/** Pourquoi un courriel est ecarte ; `null` s'il peut entrer. */
export function motifDEcart(c: CourrielEntrant, domaine: string): string | null {
  const expediteur = adresseValide(c.From?.Address);
  if (!expediteur) return 'expediteur illisible';
  if (expediteur.endsWith(`@${domaine}`)) return 'expediteur du domaine de la boite';
  const note = c.Spam?.Score ?? c.SpamScore;
  if (typeof note === 'number' && note >= SEUIL_POURRIEL) return 'pourriel';
  const auto = entete(c.Headers, 'Auto-Submitted');
  if (auto && auto.trim().toLowerCase() !== 'no') return 'reponse automatique';
  const precedence = entete(c.Headers, 'Precedence')?.trim().toLowerCase();
  if (precedence && ['bulk', 'junk', 'list', 'auto_reply'].includes(precedence)) return 'envoi de masse';
  return null;
}

/**
 * Les courriels transmis par Brevo. Rend le nombre de messages entres dans
 * une boite ; tout le reste est ecarte sans bruit (journal du serveur
 * seulement, jamais le texte).
 */
export async function recevoirCourriels(items: CourrielEntrant[], maintenant = new Date()): Promise<number> {
  const domaine = domaineBoite();
  if (!domaine) return 0;
  let entres = 0;
  for (const c of items) {
    const motif = motifDEcart(c, domaine);
    if (motif) {
      logger.info('[BOITE] courriel ecarte', { motif });
      continue;
    }
    const locales = adressesVisees(c, domaine);
    if (locales.length === 0) continue;
    const structures = await prisma.structureSante.findMany({
      where: { adresseBoite: { in: locales }, estActive: true, supprimeeLe: null },
      select: { id: true },
    });
    const expediteur = adresseValide(c.From?.Address)!;
    const message = texteDuCourriel(c);
    const depot = {
      nom: (c.From?.Name?.trim() || expediteur).slice(0, 120),
      email: adresseValide(c.ReplyTo?.Address) ?? expediteur,
      sujet: c.Subject?.trim().slice(0, 150) || null,
      message: message || '(courriel sans texte)',
      origine: 'EMAIL' as const,
      piecesJointes: Array.isArray(c.Attachments) ? c.Attachments.length : 0,
      idMessageEmail: c.MessageId?.trim().slice(0, 300) || null,
    };
    for (const { id } of structures) {
      const s = await structureOuverte(id).catch(() => null);
      if (s && (await deposer(s, depot, maintenant))) entres++;
    }
  }
  return entres;
}
