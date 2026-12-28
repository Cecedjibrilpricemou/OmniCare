import { Request, Response } from 'express';
import { espaceDeLaDemande } from '../utils/espace';
import * as authService from '../services/auth.service';
import { AuthRequest } from '../middlewares/auth.middleware';
import { TokenPair } from '../types/auth.types';
import { setAuthCookies, clearAuthCookies, setAppareilCookie, REFRESH_COOKIE } from '../utils/auth-cookies';
import { APPAREIL_COOKIE, jetonAppareil } from '../utils/appareil';
import * as appareils from '../services/appareils.service';

function sendTokens(res: Response, status: number, tokenPair: TokenPair, jeton?: string) {
  setAuthCookies(res, tokenPair);
  // S1c : l'appareil garde son jeton (ou recoit le sien) a chaque connexion.
  if (jeton) setAppareilCookie(res, jeton);
  res.status(status).json({ success: true, data: { authenticated: true } });
}

/** Qui se connecte, d'ou, et depuis quel appareil (S1c). */
function contexteDe(req: Request) {
  return {
    ipAdresse: req.ip,
    userAgent: req.get('user-agent'),
    espace: espaceDeLaDemande(req.headers),
    jetonAppareil: jetonAppareil(req.cookies?.[APPAREIL_COOKIE]),
  };
}

export async function registerController(req: Request, res: Response): Promise<void> {
  const contexte = contexteDe(req);
  const tokenPair = await authService.register(req.body, contexte);
  sendTokens(res, 201, tokenPair, contexte.jetonAppareil);
}

export async function loginController(req: Request, res: Response): Promise<void> {
  const contexte = contexteDe(req);
  const result = await authService.login(req.body, contexte);
  if ('accessToken' in result && 'refreshToken' in result) {
    sendTokens(res, 200, result, contexte.jetonAppareil);
  } else {
    res.status(200).json({ success: true, data: result });
  }
}

export async function verifyLoginOtpController(req: Request, res: Response): Promise<void> {
  const contexte = contexteDe(req);
  const tokenPair = await authService.verifyLoginOtp(req.body, contexte);
  sendTokens(res, 200, tokenPair, contexte.jetonAppareil);
}

// ── S1c : appareils connectes ─────────────────────────────────────
export async function mesSessionsController(req: AuthRequest, res: Response): Promise<void> {
  res.json({ success: true, data: await appareils.mesSessions(req.user!.userId, req.user!.sessionId) });
}

export async function fermerSessionController(req: AuthRequest, res: Response): Promise<void> {
  await appareils.fermerSession(req.user!.userId, String(req.params['id']), req.user!.sessionId);
  res.json({ success: true });
}

export async function fermerLesAutresSessionsController(req: AuthRequest, res: Response): Promise<void> {
  const fermees = await appareils.fermerLesAutresSessions(req.user!.userId, req.user!.sessionId);
  res.json({ success: true, data: { fermees } });
}

export async function logoutController(req: AuthRequest, res: Response): Promise<void> {
  await authService.logout(req.user!.sessionId, req.user!.userId, {
    ipAdresse: req.ip,
    userAgent: req.get('user-agent'),
  });
  clearAuthCookies(res);
  res.status(200).json({ success: true, message: 'Déconnexion réussie' });
}

export async function refreshController(req: Request, res: Response): Promise<void> {
  const tokenFromCookie: string | undefined = req.cookies?.[REFRESH_COOKIE];
  const tokenFromBody: string | undefined = req.body?.refreshToken;
  const refreshToken = tokenFromCookie ?? tokenFromBody;

  // 2026-12-15 : un visiteur qui n'a jamais ouvert de session n'est pas une
  // erreur. L'application tente ce renouvellement a chaque ouverture de page ;
  // repondre 400 mettait une ligne rouge dans la console de tout visiteur du
  // site public. On repond « pas de session », sans poser de cookie.
  // Un jeton present mais faux ou expire reste refuse (401) plus bas.
  if (!refreshToken) {
    res.status(200).json({ success: true, data: { authenticated: false } });
    return;
  }

  const tokenPair = await authService.refreshTokens(refreshToken, espaceDeLaDemande(req.headers));
  sendTokens(res, 200, tokenPair);
}

export async function getMeController(req: AuthRequest, res: Response): Promise<void> {
  const utilisateur = await authService.getMe(req.user!.userId, req.user!.sessionId);
  res.status(200).json({ success: true, data: utilisateur });
}

export async function changerMotDePasseController(req: AuthRequest, res: Response): Promise<void> {
  await authService.changerMotDePasse(req.user!.userId, req.body, req.user!.sessionId);
  res.status(200).json({ success: true, message: 'Mot de passe mis à jour avec succès' });
}

export async function updateProfilController(req: AuthRequest, res: Response): Promise<void> {
  await authService.updateProfil(req.user!.userId, req.body);
  const utilisateur = await authService.getMe(req.user!.userId, req.user!.sessionId);
  res.status(200).json({ success: true, data: utilisateur });
}

export async function forgotPasswordController(req: Request, res: Response): Promise<void> {
  const data = await authService.demanderResetMotDePasse(req.body);
  res.status(200).json({
    success: true,
    message: 'Si ce compte existe, un code de réinitialisation a été envoyé par email.',
    data,
  });
}

export async function verifierCodeResetController(req: Request, res: Response): Promise<void> {
  const data = await authService.verifierCodeReset(req.body);
  res.status(200).json({ success: true, data });
}

export async function resetPasswordController(req: Request, res: Response): Promise<void> {
  await authService.reinitialiserMotDePasse(req.body);
  res.status(200).json({ success: true, message: 'Mot de passe réinitialisé avec succès.' });
}
