// middlewares/recaptcha.middleware.ts — exige la case « Je ne suis pas un
// robot » cochee (voir services/recaptcha.service.ts). Le jeton arrive dans
// l'en-tete X-Recaptcha : les schemas des corps de requete restent tels quels.
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/app-error';
import { verifierJeton } from '../services/recaptcha.service';

export const MESSAGE_RECAPTCHA = 'Cochez la case « Je ne suis pas un robot », puis recommencez.';

export function exigerRecaptcha(req: Request, _res: Response, next: NextFunction): void {
  const brut = req.headers['x-recaptcha'];
  const jeton = Array.isArray(brut) ? brut[0] : brut;
  verifierJeton(jeton, req.ip)
    .then((resultat) => {
      if (resultat === 'REFUSE') next(new AppError(MESSAGE_RECAPTCHA, 400, true, { code: 'RECAPTCHA' }));
      else next();
    })
    .catch(next);
}
