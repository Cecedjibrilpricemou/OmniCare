// src/utils/espace.ts — l'espace d'ou vient une demande (V2, docs/V2-TROIS-ESPACES.md).
//
// Chaque application - front-office, espace professionnel, back-office - a
// son propre nginx, qui pose l'en-tete `X-Espace` sur toute demande transmise
// a l'API, **en ecrasant** ce que le navigateur aurait envoye. L'API n'est
// joignable que par le reseau Docker interne : l'en-tete ne peut donc venir
// que de l'un de ces nginx.
//
// **Sans en-tete, c'est la V1** : l'application unique d'avant la bascule, et
// le poste de developpement. Rien n'y change.
//
// Avec un en-tete, un compte n'entre que dans son espace : connexion, code,
// renouvellement de session, chaque demande et le temps reel.
import { ESPACE_DU_ROLE, type EspacePlateforme, type Role } from '@baobaoheath/shared-types';

import { env } from '../config/env';
import { AppError } from './app-error';

export const EN_TETE_ESPACE = 'x-espace';
const ESPACES: readonly EspacePlateforme[] = ['front', 'pro', 'admin'];

/** L'espace d'une demande, ou `null` pour la V1 (aucun en-tete, ou une valeur inconnue). */
export function espaceDeLaDemande(entetes: Record<string, string | string[] | undefined>): EspacePlateforme | null {
  const brut = entetes[EN_TETE_ESPACE];
  const valeur = (Array.isArray(brut) ? brut[0] : brut)?.trim().toLowerCase();
  return valeur && (ESPACES as readonly string[]).includes(valeur) ? (valeur as EspacePlateforme) : null;
}

/** Ce role peut-il travailler dans cet espace ? Toujours oui en V1. */
export function roleDansLEspace(espace: EspacePlateforme | null, role: string): boolean {
  return espace === null || ESPACE_DU_ROLE[role as Role] === espace;
}

/**
 * Un compte hors de son espace. Le refus dit vers quel espace aller quand
 * c'est le front-office ou l'espace professionnel ; **jamais quand c'est
 * l'administration** : le site public ne devoile pas le back-office.
 */
export class HorsEspaceError extends AppError {
  constructor(role: string) {
    const espace = ESPACE_DU_ROLE[role as Role];
    super("Ce compte ne se connecte pas ici. Utilisez l'adresse de votre espace.", 403, true, {
      code: 'HORS_ESPACE',
      ...(espace && espace !== 'admin' ? { espace } : {}),
    });
  }
}

/** Refuse un compte hors de l'espace de la demande. */
export function verifierEspace(espace: EspacePlateforme | null, role: string): void {
  if (!roleDansLEspace(espace, role)) throw new HorsEspaceError(role);
}

/**
 * L'adresse de l'espace d'un role, pour les liens des courriels. Sans
 * adresse declaree (`PRO_URL`, `ADMIN_URL`), celle de la V1 : un seul site.
 */
export function adresseDeLEspaceDuRole(role: string): string {
  const espace = ESPACE_DU_ROLE[role as Role];
  const adresse = espace === 'pro' ? env.PRO_URL : espace === 'admin' ? env.ADMIN_URL : undefined;
  return (adresse || env.FRONTEND_URL).replace(/\/+$/, '');
}
