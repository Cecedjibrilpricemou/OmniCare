import { Request, Response } from 'express';
import { ACCESS_COOKIE } from '../middlewares/auth.middleware';
import { verifyAccessToken } from '../utils/jwt.utils';
import { noterVisite } from '../services/audience.service';

/** Une session valide ? Le jeton seul suffit : on ne lit rien en base pour une page vue. */
function aUneSession(req: Request): boolean {
  const jeton = (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
  if (!jeton) return false;
  try {
    verifyAccessToken(jeton);
    return true;
  } catch {
    return false;
  }
}

// ─── Une page vue (2026-12-07) ────────────────────────────
// Rien n'est renvoye, rien n'est garde sur la personne : un compteur du jour.
export async function noterVisiteController(req: Request, res: Response): Promise<void> {
  await noterVisite({ ip: req.ip, userAgent: req.get('user-agent'), connecte: aUneSession(req) });
  res.status(204).end();
}
