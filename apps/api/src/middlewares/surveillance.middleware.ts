// middlewares/surveillance.middleware.ts — compte ce que les alertes
// surveillent (S7a, 2026-12-13), a la fin de chaque reponse.
//
//   - une erreur du serveur (5xx) ;
//   - un refus d'acces (403, « vous n'avez pas le droit »). Pas les 401 : une
//     session qui expire et se renouvelle en rend un, normalement, a chaque
//     utilisateur ; les connexions echouees sont comptees a part, dans la
//     base (evenements_connexion) ;
//   - un export reussi, par compte (une adresse qui finit par « export »).
//
// Rien n'est lu de la requete au-dela du code rendu, du chemin et du compte.
import type { NextFunction, Response } from 'express';
import type { AuthRequest } from './auth.middleware';
import { compter, compterExport } from '../services/surveillance-compteurs.service';

/** /journal/export, /patients/me/export, /fhir/$export… */
const EXPORT = /(\/|\$)export[^/]*$/i;

export function surveillerReponses(req: AuthRequest, res: Response, next: NextFunction): void {
  res.on('finish', () => {
    const statut = res.statusCode;
    if (statut >= 500) compter('ERREUR');
    else if (statut === 403) compter('REFUS');
    else if (statut < 400 && req.user && EXPORT.test(req.originalUrl.split('?')[0] ?? '')) compterExport(req.user.userId);
  });
  next();
}
