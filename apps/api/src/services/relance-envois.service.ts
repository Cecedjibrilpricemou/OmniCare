// src/services/relance-envois.service.ts
//
// Ce que le registre des envois permet de faire (P9) : relancer les echecs,
// les montrer a l'administration, les renvoyer a la main, et oublier les
// vieilles lignes.
//
// A part du registre parce qu'il faut ici les deux expediteurs, et que ce
// sont eux qui ecrivent dans le registre : les reunir dans un meme fichier
// ferait une boucle d'imports.
import type { EnvoiSortantView, FiltreEnvoisDto, PageEnvoisView, StatutEnvoi } from '@baobaoheath/shared-types';

import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { AppError, ConflictError, NotFoundError } from '../utils/app-error';
import { expedierCourriel } from './courriel.service';
import { expedierSms } from './notification.service';
import { apresEchec, messageErreur } from './registre-envois.service';

/** Une relance ne traite pas plus que cela a la fois : la suivante prendra le reste. */
const LOT_RELANCE = 50;

/**
 * Le temps qu'on se reserve un message avant de le relancer : si deux
 * serveurs tournent, le second ne l'envoie pas une deuxieme fois.
 */
const RESERVATION_MS = 5 * 60_000;

/** Le registre dit ce qui est parti, pas pour toujours. */
export const CONSERVATION_JOURS = 90;

type EnvoiEnBase = {
  id: string;
  canal: 'SMS' | 'EMAIL';
  destinataire: string;
  sujet: string | null;
  contenu: string | null;
  sensible: boolean;
  statut: StatutEnvoi;
  tentatives: number;
  derniereErreur: string | null;
  prochaineTentativeLe: Date | null;
  envoyeLe: Date | null;
  creeLe: Date;
};

async function expedier(e: EnvoiEnBase): Promise<void> {
  if (e.canal === 'SMS') {
    await expedierSms(e.destinataire, e.contenu!);
    return;
  }
  await expedierCourriel({ destinataire: e.destinataire, sujet: e.sujet ?? '', html: e.contenu! });
}

/** Un essai de plus sur un message deja enregistre, et sa trace. */
async function retenter(e: EnvoiEnBase, suivreLeCalendrier: boolean): Promise<{ parti: boolean; erreur?: string }> {
  const tentatives = e.tentatives + 1;
  try {
    await expedier(e);
  } catch (err: unknown) {
    const erreur = messageErreur(err);
    const suite = suivreLeCalendrier ? apresEchec(tentatives, new Date()) : { statut: e.statut, prochaineTentativeLe: e.prochaineTentativeLe };
    await prisma.envoiSortant.update({ where: { id: e.id }, data: { tentatives, derniereErreur: erreur, ...suite } });
    return { parti: false, erreur };
  }
  // Parti : le contenu n'a plus de raison d'etre garde.
  await prisma.envoiSortant.update({
    where: { id: e.id },
    data: { tentatives, statut: 'ENVOYE', envoyeLe: new Date(), contenu: null, prochaineTentativeLe: null },
  });
  return { parti: true };
}

/**
 * La relance automatique : les echecs dont l'heure est venue.
 *
 * Chaque message est d'abord **reserve** (sa prochaine tentative repoussee),
 * et seulement s'il l'a bien ete : deux serveurs ne l'enverront pas deux fois.
 */
export async function relancerEnvois(maintenant = new Date()): Promise<{ partis: number; echecs: number }> {
  const dus = await prisma.envoiSortant.findMany({
    where: { statut: 'ECHEC', prochaineTentativeLe: { lte: maintenant }, contenu: { not: null } },
    orderBy: { prochaineTentativeLe: 'asc' },
    take: LOT_RELANCE,
  });
  let partis = 0;
  let echecs = 0;
  for (const e of dus) {
    const reserve = await prisma.envoiSortant.updateMany({
      where: { id: e.id, statut: 'ECHEC', prochaineTentativeLe: e.prochaineTentativeLe },
      data: { prochaineTentativeLe: new Date(maintenant.getTime() + RESERVATION_MS) },
    });
    if (reserve.count !== 1) continue;
    const r = await retenter(e, true);
    if (r.parti) partis++;
    else echecs++;
  }
  return { partis, echecs };
}

/**
 * Le renvoi a la main, depuis l'ecran de l'administration.
 *
 * Il marche aussi sur un message abandonne : quelqu'un a peut-etre corrige
 * l'adresse ou la configuration entre-temps. Un nouvel echec ne relance pas
 * le compteur automatique d'un message abandonne.
 */
export async function renvoyer(id: string): Promise<EnvoiSortantView> {
  const e = await prisma.envoiSortant.findUnique({ where: { id } });
  if (!e) throw new NotFoundError('Envoi introuvable');
  if (e.statut === 'ENVOYE') throw new ConflictError('Ce message est déjà parti');
  if (!e.contenu) {
    throw new ConflictError(
      "Ce message n'est pas conservé (code ou identifiants) : il ne se renvoie pas. La personne doit en refaire la demande",
    );
  }
  const r = await retenter(e, e.statut === 'ECHEC');
  if (!r.parti) throw new AppError(`Le renvoi a échoué : ${r.erreur}`, 502);
  logger.info('[ENVOIS] renvoye a la main', { id, canal: e.canal });
  const apres = await prisma.envoiSortant.findUniqueOrThrow({ where: { id } });
  return versVue(apres);
}

export async function listerEnvois(filtre: FiltreEnvoisDto, maintenant = new Date()): Promise<PageEnvoisView> {
  const page = filtre.page ?? 1;
  const limit = filtre.limit ?? 50;
  const where = {
    ...(filtre.statut ? { statut: filtre.statut } : {}),
    ...(filtre.canal ? { canal: filtre.canal } : {}),
  };
  const depuis = new Date(maintenant.getTime() - 7 * 24 * 60 * 60_000);
  const [lignes, total, groupes] = await Promise.all([
    prisma.envoiSortant.findMany({ where, orderBy: { creeLe: 'desc' }, skip: (page - 1) * limit, take: limit }),
    prisma.envoiSortant.count({ where }),
    prisma.envoiSortant.groupBy({ by: ['statut'], where: { creeLe: { gte: depuis } }, _count: { _all: true } }),
  ]);
  const compteurs: Record<StatutEnvoi, number> = { ENVOYE: 0, ECHEC: 0, ABANDONNE: 0 };
  for (const g of groupes) compteurs[g.statut] = g._count._all;
  return {
    envois: lignes.map(versVue),
    meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    compteurs,
  };
}

/** Les lignes de plus de 90 jours, quel que soit leur statut. */
export async function purgerEnvois(maintenant = new Date()): Promise<{ supprimes: number }> {
  const avant = new Date(maintenant.getTime() - CONSERVATION_JOURS * 24 * 60 * 60_000);
  const { count } = await prisma.envoiSortant.deleteMany({ where: { creeLe: { lt: avant } } });
  return { supprimes: count };
}

export function versVue(e: EnvoiEnBase): EnvoiSortantView {
  const renvoyable = e.statut !== 'ENVOYE' && e.contenu !== null;
  // L'apercu d'un SMS est son texte, deja neutre (EF-11-02) ; celui d'un
  // courriel, son sujet - jamais son HTML.
  const apercu = e.canal === 'SMS' ? e.contenu : e.sujet;
  return {
    id: e.id,
    canal: e.canal,
    destinataire: e.destinataire,
    apercu,
    sensible: e.sensible,
    statut: e.statut,
    tentatives: e.tentatives,
    derniereErreur: e.derniereErreur,
    prochaineTentativeLe: e.prochaineTentativeLe?.toISOString() ?? null,
    envoyeLe: e.envoyeLe?.toISOString() ?? null,
    creeLe: e.creeLe.toISOString(),
    renvoyable,
  };
}
