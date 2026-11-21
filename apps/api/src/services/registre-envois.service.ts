// src/services/registre-envois.service.ts
//
// Le registre de ce qui sort de la plateforme, par SMS ou par courriel (P9).
//
// Avant lui, un message qui ne partait pas laissait une ligne dans les
// journaux du serveur, et c'etait tout : personne ne le voyait, personne ne
// le renvoyait. Un rendez-vous confirme a un patient qui n'en a rien su.
//
// Trois regles tiennent ce fichier :
//
//   1. **Le registre ne fait jamais echouer un envoi.** S'il ne peut pas
//      ecrire, il le dit dans les journaux et laisse le message suivre son
//      cours, parti ou non.
//   2. **Le contenu n'est garde que le temps de pouvoir le renvoyer.** Des que
//      le message est parti, il est efface : le registre dit qu'un message est
//      parti, pas ce qu'il disait.
//   3. **Un message sensible n'est jamais conserve** : ni son contenu, ni son
//      sujet (celui du code de connexion porte le code). Un code de
//      verification ou des identifiants ne se renvoient pas, ils se
//      redemandent - le code aurait expire, et un mot de passe n'a rien a
//      faire dans une table.
import type { CanalEnvoi, StatutEnvoi } from '@baobaoheath/shared-types';

import { logger } from '../config/logger';
import { prisma } from '../config/prisma';

/** Apres le premier echec : 1 minute, puis 10 minutes, puis 1 heure. */
export const DELAIS_RELANCE_MS = [60_000, 10 * 60_000, 60 * 60_000] as const;

/** Le premier essai et ses trois relances. Au-dela, le message est abandonne. */
export const TENTATIVES_MAX = DELAIS_RELANCE_MS.length + 1;

/** Une erreur d'operateur peut etre longue ; le registre n'en garde que le debut. */
const ERREUR_MAX = 500;

export type EnvoiAJournaliser = {
  canal: CanalEnvoi;
  destinataire: string;
  /** Le sujet d'un courriel. */
  sujet?: string;
  /** Le texte du SMS, ou le HTML du courriel. */
  contenu: string;
  /** Code, identifiants, mot de passe : rien n'en est conserve. */
  sensible?: boolean;
};

export function messageErreur(e: unknown): string {
  const brut = e instanceof Error ? e.message : String(e);
  return brut.length > ERREUR_MAX ? brut.slice(0, ERREUR_MAX) + '…' : brut;
}

/**
 * Ce que devient un message apres un echec, selon le nombre d'essais deja
 * faits (celui-ci compris).
 */
export function apresEchec(
  tentatives: number,
  maintenant: Date,
): { statut: Extract<StatutEnvoi, 'ECHEC' | 'ABANDONNE'>; prochaineTentativeLe: Date | null } {
  if (tentatives >= TENTATIVES_MAX) return { statut: 'ABANDONNE', prochaineTentativeLe: null };
  const delai = DELAIS_RELANCE_MS[Math.max(0, tentatives - 1)]!;
  return { statut: 'ECHEC', prochaineTentativeLe: new Date(maintenant.getTime() + delai) };
}

/**
 * Tente l'envoi et en garde la trace.
 *
 * Le resultat de `tenter` est rendu tel quel, et son erreur relancee telle
 * quelle : pour l'appelant, rien ne change. Un code de connexion qui ne part
 * pas doit toujours faire echouer la connexion.
 */
export async function journaliserEnvoi<T>(e: EnvoiAJournaliser, tenter: () => Promise<T>): Promise<T> {
  const sensible = e.sensible === true;
  const base = {
    canal: e.canal,
    destinataire: e.destinataire,
    sujet: sensible ? null : e.sujet ?? null,
    sensible,
  };
  try {
    const resultat = await tenter();
    await consigner({ ...base, contenu: null, statut: 'ENVOYE', envoyeLe: new Date() });
    return resultat;
  } catch (erreur: unknown) {
    // Un message sensible ne se renvoie pas : il est abandonne d'emblee, sans
    // contenu. L'utilisateur redemandera son code.
    const suite = sensible
      ? { statut: 'ABANDONNE' as const, prochaineTentativeLe: null }
      : apresEchec(1, new Date());
    await consigner({
      ...base,
      contenu: sensible ? null : e.contenu,
      derniereErreur: messageErreur(erreur),
      ...suite,
    });
    throw erreur;
  }
}

type Ligne = {
  canal: CanalEnvoi;
  destinataire: string;
  sujet: string | null;
  contenu: string | null;
  sensible: boolean;
  statut: StatutEnvoi;
  envoyeLe?: Date;
  derniereErreur?: string;
  prochaineTentativeLe?: Date | null;
};

async function consigner(ligne: Ligne): Promise<void> {
  try {
    await prisma.envoiSortant.create({ data: ligne });
  } catch (e: unknown) {
    // Regle 1 : le registre ne fait jamais echouer un envoi.
    logger.warn('[ENVOIS] registre indisponible', { canal: ligne.canal, statut: ligne.statut, erreur: messageErreur(e) });
  }
}
