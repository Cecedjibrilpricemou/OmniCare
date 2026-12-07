// S3, point 5 : aucune reponse de l'API n'est gardee par le navigateur.
//
// Les documents imprimables (ordonnance, compte rendu, resultats, recus)
// s'ouvrent dans un onglet, directement depuis l'API ; les ecrans lisent le
// dossier en JSON. Sans `Cache-Control`, le navigateur pouvait garder ces
// pages sur le disque : sur l'ordinateur partage d'un centre de sante ou d'un
// cybercafe, la personne suivante les retrouvait par l'historique.
//
// `no-store` : rien n'est ecrit, ni par le navigateur ni par un intermediaire.
// Une route qui veut autre chose pose son propre en-tete apres celui-ci, et le
// remplace (les parametres publics, par exemple, se gardent une minute).
//
// Laisses tels quels : les listes publiques, identiques pour tout le monde
// et sans rien de personnel. Elles gardent leur revalidation (304), utile sur
// une connexion lente.
import type { NextFunction, Request, Response } from 'express';

export const PREFIXES_PUBLICS = [
  '/medicaments',
  '/parametres',
  '/apparence',
  '/referentiels',
  '/geographie',
  '/metiers',
  '/recherche',
  '/textes-consentement',
] as const;

/** Monte sous `/api/v1` : `req.path` commence apres ce prefixe. */
export function sansCache(req: Request, res: Response, next: NextFunction): void {
  const publique = PREFIXES_PUBLICS.some((p) => req.path === p || req.path.startsWith(`${p}/`));
  if (!publique) res.setHeader('Cache-Control', 'no-store');
  next();
}
