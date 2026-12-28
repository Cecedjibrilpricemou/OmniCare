import { espaceDeLaDemande, HorsEspaceError, roleDansLEspace } from '../utils/espace';
import { Request, Response, NextFunction } from 'express';
import { exigeCodeApplication } from '@baobaoheath/shared-types';
import { codeApplicationExige } from '../services/securite-connexion.service';
import { verifyAccessToken } from '../utils/jwt.utils';
import { JwtPayload } from '../types/auth.types';
import { prisma } from '../config/prisma';
import { AppError, UnauthorizedError, ForbiddenError } from '../utils/app-error';
import { setContextUserId } from '../utils/request-context';
import { noterCompteActif } from '../services/audience.service';

export interface AuthRequest extends Request {
  user?: JwtPayload;
}

export const ACCESS_COOKIE = 'bb_access';
export const CSRF_COOKIE = 'bb_csrf';
const CSRF_HEADER = 'x-csrf-token';
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * S1d (2026-12-06) : un compte du back-office sans code d'application n'a
 * acces qu'a ces adresses, le temps de le mettre en place. Le reste lui est
 * refuse, meme avec une session ouverte : le second facteur n'est pas une
 * page qu'on contourne en tapant une autre adresse.
 */
const PREFIXE_AUTH = '/api/v1/auth';
export function permiseSansCodeApplication(adresse: string): boolean {
  const chemin = adresse.split('?')[0].replace(/\/+$/, '');
  return chemin === `${PREFIXE_AUTH}/me`
    || chemin === `${PREFIXE_AUTH}/logout`
    || chemin === `${PREFIXE_AUTH}/code-application`
    || chemin.startsWith(`${PREFIXE_AUTH}/code-application/`);
}

export class CodeApplicationRequisError extends AppError {
  constructor() {
    super('Mettez en place votre code d’application pour continuer.', 403, true, { code: 'CODE_APPLICATION_REQUIS' });
  }
}

async function lireSession(token: string): Promise<{ payload: JwtPayload; codeApplicationAMettreEnPlace: boolean }> {
  const payload = verifyAccessToken(token);
  const session = await prisma.session.findUnique({
    where: { id: payload.sessionId },
    include: { utilisateur: true },
  });

  if (!session || session.idUtilisateur !== payload.userId || session.expireLe < new Date()) {
    throw new UnauthorizedError('Session expirée ou invalide');
  }
  if (!session.utilisateur.estActif) {
    throw new UnauthorizedError('Utilisateur désactivé');
  }

  const { role, twoFaActive, idStructure } = session.utilisateur;
  // 2026-12-28 : l'admin de structure suit l'interrupteur du super admin, son
  // personnel celui de la structure ;
  // sa session ouverte avant l'activation n'est pas arretee. Les autres roles
  // ne lisent rien de plus.
  const exige = exigeCodeApplication(role)
    || (!twoFaActive && (await codeApplicationExige(role, session.ouverteLe, idStructure)));
  return {
    payload: {
      userId: session.utilisateur.id,
      role,
      sessionId: session.id,
    },
    codeApplicationAMettreEnPlace: exige && !twoFaActive,
  };
}

/**
 * Shared by the HTTP `authenticate` middleware and the WebSocket handshake —
 * one source of truth for "is this access token still backed by a live session".
 * S1d : le temps reel attend lui aussi le code d'application.
 */
export async function verifySessionFromToken(token: string): Promise<JwtPayload> {
  const { payload, codeApplicationAMettreEnPlace } = await lireSession(token);
  if (codeApplicationAMettreEnPlace) throw new CodeApplicationRequisError();
  return payload;
}

export async function authenticate(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const cookieToken = (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
  const authHeader = req.headers.authorization;
  const headerToken = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : undefined;
  const token = cookieToken ?? headerToken;

  if (!token) {
    next(new UnauthorizedError('Token manquant ou invalide'));
    return;
  }

  let codeApplicationAMettreEnPlace = false;
  try {
    const lue = await lireSession(token);
    req.user = lue.payload;
    codeApplicationAMettreEnPlace = lue.codeApplicationAMettreEnPlace;
    setContextUserId(req.user.userId);
  } catch {
    next(new UnauthorizedError('Token expiré ou invalide'));
    return;
  }

  // V2 : un jeton n'ouvre que l'espace de son compte. Un jeton
  // d'administrateur presente au site public est refuse, et inversement.
  if (!roleDansLEspace(espaceDeLaDemande(req.headers), req.user.role)) {
    next(new HorsEspaceError(req.user.role));
    return;
  }

  if (codeApplicationAMettreEnPlace && !permiseSansCodeApplication(req.originalUrl ?? '')) {
    next(new CodeApplicationRequisError());
    return;
  }

  // Le compteur de visites (2026-12-07) : un compte de plus aujourd'hui.
  // Il ne ralentit ni ne fait echouer la requete.
  noterCompteActif(req.user.userId);

  if (MUTATING_METHODS.has(req.method)) {
    const csrfCookie = (req.cookies as Record<string, string> | undefined)?.[CSRF_COOKIE];
    const csrfHeader = req.headers[CSRF_HEADER];
    if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
      next(new ForbiddenError('Jeton CSRF manquant ou invalide'));
      return;
    }
  }

  next();
}
