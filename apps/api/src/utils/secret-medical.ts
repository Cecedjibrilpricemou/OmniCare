// src/utils/secret-medical.ts — l'administration de la plateforme ne lit aucun
// contenu medical (decision du 2026-12-07, S2).
//
// Super administrateur, administration nationale et regionale gerent la
// plateforme : comptes, structures, chiffres, journal, relecture des acces
// d'urgence. Aucun de ces gestes ne demande de lire une ordonnance, une
// commande de medicaments ou un dossier. Le secret medical reste aux soignants
// et au patient ; un compte d'administration vole n'ouvre aucun dossier.
//
// L'identite (nom, date de naissance, doublons, corrections) n'est pas du soin :
// elle reste geree par l'administration, et ne passe pas par ici.
import { AppError } from './app-error';

export const ADMINISTRATION_PLATEFORME: readonly string[] = ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'];

export class SecretMedicalError extends AppError {
  constructor() {
    super("L'administration de la plateforme ne consulte pas le contenu medical.", 403, true, { code: 'SECRET_MEDICAL' });
  }
}

/** Refuse avant toute lecture : l'existence meme de l'objet n'est pas revelee. */
export function refuserAdministrationPlateforme(role: string): void {
  if (ADMINISTRATION_PLATEFORME.includes(role)) throw new SecretMedicalError();
}
