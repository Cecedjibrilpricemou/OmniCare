import { Request, Response } from 'express';
import { espaceDeLaDemande } from '../utils/espace';
import * as authService from '../services/auth.service';
import { AuthRequest } from '../middlewares/auth.middleware';
import { TokenPair } from '../types/auth.types';
import { setAuthCookies, clearAuthCookies, setAppareilCookie, REFRESH_COOKIE } from '../utils/auth-cookies';
import { APPAREIL_COOKIE, jetonAppareil } from '../utils/appareil';
import * as appareils from '../services/appareils.service';
import * as google from '../services/connexion-google.service';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { AppError } from '../utils/app-error';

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

// ── Connexion Google des patients (2026-12-30) ──────────────────────
//
// Deux cookies temporaires, sous /api/v1/auth/google seulement :
// - l'etat de la demande, `SameSite=Lax` : il doit revenir avec la redirection
//   de Google, qui arrive d'un autre site (une navigation, en GET) ;
// - l'identite en attente d'inscription, `SameSite=Strict` : seules nos
//   pages, sur notre site, s'en servent. Une page d'un autre site ne peut pas
//   finir l'inscription a la place du patient.
const CHEMIN_GOOGLE = '/api/v1/auth/google';
const COOKIE_ETAT = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: CHEMIN_GOOGLE,
  maxAge: google.DUREE_ETAT_MS,
};
const COOKIE_INSCRIPTION = { ...COOKIE_ETAT, sameSite: 'strict' as const, maxAge: google.DUREE_INSCRIPTION_MS };

function pageDuSite(chemin: string): string {
  return `${env.FRONTEND_URL.replace(/\/+$/, '')}${chemin}`;
}

function texteDe(valeur: unknown): string | undefined {
  return typeof valeur === 'string' && valeur.length <= 2048 ? valeur : undefined;
}

/** Le bouton « Continuer avec Google » des pages connexion et inscription. */
export function redirectionGoogleController(req: Request, res: Response): void {
  try {
    const { url, cookie } = google.preparerRedirection('connexion', {
      appareil: jetonAppareil(req.cookies?.[APPAREIL_COOKIE]),
    });
    res.cookie(google.COOKIE_GOOGLE, cookie, COOKIE_ETAT);
    res.redirect(302, url);
  } catch {
    res.redirect(302, pageDuSite('/auth/login?google=indisponible'));
  }
}

/** « Lier mon compte Google », depuis le profil d'un patient connecte. */
export function liaisonGoogleController(req: AuthRequest, res: Response): void {
  let depart: { url: string; cookie: string };
  try {
    depart = google.preparerRedirection('liaison', { userId: req.user!.userId });
  } catch {
    throw new AppError("La connexion Google n'est pas disponible pour le moment.", 503, true, { code: 'GOOGLE_INDISPONIBLE' });
  }
  res.cookie(google.COOKIE_GOOGLE, depart.cookie, COOKIE_ETAT);
  res.json({ success: true, data: { url: depart.url } });
}

/** Le retour de Google. Repond toujours par une redirection vers le site. */
export async function retourGoogleController(req: Request, res: Response): Promise<void> {
  const cookieEtat = req.cookies?.[google.COOKIE_GOOGLE] as string | undefined;
  res.clearCookie(google.COOKIE_GOOGLE, { ...COOKIE_ETAT, maxAge: 0 });

  let etat: google.EtatGoogle | null = null;
  try {
    etat = google.lireEtat(cookieEtat, texteDe(req.query['state']));
    if (req.query['error'] !== undefined) throw new google.ErreurGoogle('annule');
    const code = texteDe(req.query['code']);
    if (!code) throw new google.ErreurGoogle('echec');

    const identite = await google.echangerCode(code);
    const appareil = etat.appareil ?? jetonAppareil(undefined);
    const resultat = await google.traiterRetour(etat, identite, {
      ipAdresse: req.ip,
      userAgent: req.get('user-agent'),
      jetonAppareil: appareil,
    });

    switch (resultat.type) {
      case 'connecte':
        setAuthCookies(res, resultat.jetons);
        setAppareilCookie(res, appareil);
        // La page relit le compte (/auth/me), puis ouvre le tableau de bord.
        return res.redirect(302, pageDuSite('/auth/login?google=connecte'));
      case 'inscription':
        res.cookie(google.COOKIE_GOOGLE_INSCRIPTION, resultat.cookie, COOKIE_INSCRIPTION);
        return res.redirect(302, pageDuSite('/auth/register?google=1'));
      case 'lie':
        return res.redirect(302, pageDuSite('/patient/profil?google=lie'));
      case 'erreur':
        throw new google.ErreurGoogle(resultat.code);
    }
  } catch (erreur: unknown) {
    const code = erreur instanceof google.ErreurGoogle ? erreur.code : 'echec';
    if (!(erreur instanceof google.ErreurGoogle)) {
      logger.error('[GOOGLE] retour impossible', { error: erreur instanceof Error ? erreur.message : String(erreur) });
    }
    const page = etat?.intention === 'liaison' ? '/patient/profil' : '/auth/login';
    res.redirect(302, pageDuSite(`${page}?google=${code}`));
  }
}

/** Ce que Google a donne, pour pre-remplir la fin de l'inscription. */
export function inscriptionGoogleDemandeeController(req: Request, res: Response): void {
  const { prenom, nom, email } = google.lireInscription(req.cookies?.[google.COOKIE_GOOGLE_INSCRIPTION]);
  res.json({ success: true, data: { prenom, nom, email } });
}

/** La fin de l'inscription par Google : le compte, puis la session. */
export async function terminerInscriptionGoogleController(req: Request, res: Response): Promise<void> {
  const contexte = contexteDe(req);
  const jetons = await google.terminerInscription(req.cookies?.[google.COOKIE_GOOGLE_INSCRIPTION], req.body, contexte);
  res.clearCookie(google.COOKIE_GOOGLE_INSCRIPTION, { ...COOKIE_INSCRIPTION, maxAge: 0 });
  sendTokens(res, 201, jetons, contexte.jetonAppareil);
}

export async function detacherGoogleController(req: AuthRequest, res: Response): Promise<void> {
  await google.detacherGoogle(req.user!.userId);
  res.json({ success: true });
}
