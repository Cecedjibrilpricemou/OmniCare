import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { toutVaBien, verifierDependances } from '../services/sante.service';

/**
 * S7b (2026-12-13) : la sante publique, pour la surveillance de
 * disponibilite (UptimeRobot).
 *
 * `/health` n'est pas joignable de l'exterieur : nginx ne relaie que `/api/`.
 * Une sonde posee sur `https://<site>/health` recevait la page d'accueil, avec
 * un 200 — elle aurait dit « en ligne » avec l'API arretee. Cette route-ci
 * passe par le meme chemin que les vraies requetes : nginx, l'API, la base et
 * Redis.
 *
 * **Elle ne dit rien d'autre que « ok » ou « indisponible ».** Ni version, ni
 * environnement, ni nom de composant : elle est ouverte a tous, et ce qui
 * tombe en panne ne regarde que l'equipe, qui a les journaux.
 *
 * Son propre quota, en memoire : elle ne consomme pas celui des personnes, et
 * elle continue de repondre quand Redis — qui porte les autres quotas — est
 * justement en panne.
 */
const router = Router();

export const santeLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { statut: 'trop de requetes' },
});

router.get('/', santeLimiter, async (_req: Request, res: Response) => {
  const ok = toutVaBien(await verifierDependances());
  res.status(ok ? 200 : 503).json({ statut: ok ? 'ok' : 'indisponible' });
});

export default router;
