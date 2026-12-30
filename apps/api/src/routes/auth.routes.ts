import { Router } from 'express';
import {
  registerController,
  loginController,
  verifyLoginOtpController,
  logoutController,
  refreshController,
  getMeController,
  changerMotDePasseController,
  mesSessionsController,
  fermerSessionController,
  fermerLesAutresSessionsController,
  updateProfilController,
  forgotPasswordController,
  resetPasswordController,
  verifierCodeResetController,
  redirectionGoogleController,
  liaisonGoogleController,
  retourGoogleController,
  inscriptionGoogleDemandeeController,
  terminerInscriptionGoogleController,
  detacherGoogleController,
} from '../controllers/auth.controller';
import { Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import { getMe } from '../services/auth.service';
import * as telephone from '../services/telephone.service';
import * as codeApplication from '../services/code-application.service';
import { requireRole } from '../middlewares/rbac.middleware';
import { ROLE_CODE_APPLICATION_SUR_DEMANDE, ROLES_CODE_APPLICATION } from '@baobaoheath/shared-types';
import {
  changePasswordSchema,
  codeApplicationSchema,
  confirmerChangementTelephoneSchema,
  demanderChangementTelephoneSchema,
  forgotPasswordSchema,
  inscriptionGoogleSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  verifierCodeResetSchema,
  updateProfileSchema,
  verifyLoginOtpSchema,
} from '../validators/api.schemas';

import { exigerRecaptcha } from '../middlewares/recaptcha.middleware';

const router = Router();

// La case « Je ne suis pas un robot » d'abord : un robot ne va pas plus loin.
router.post('/register', exigerRecaptcha, validateBody(registerSchema), registerController);
router.post('/login', exigerRecaptcha, validateBody(loginSchema), loginController);
router.post('/verify-otp', validateBody(verifyLoginOtpSchema), verifyLoginOtpController);
router.post('/refresh', validateBody(refreshSchema), refreshController);
router.post('/logout', authenticate, logoutController);
router.get('/me', authenticate, getMeController);
router.put('/change-password', authenticate, validateBody(changePasswordSchema), changerMotDePasseController);
// S1c : les appareils connectes du compte.
router.get('/sessions', authenticate, mesSessionsController);
router.post('/sessions/fermer-les-autres', authenticate, fermerLesAutresSessionsController);
router.delete('/sessions/:id', authenticate, fermerSessionController);
router.put('/profile', authenticate, validateBody(updateProfileSchema), updateProfilController);
// Le numero : mot de passe d'abord, puis code envoye a l'adresse e-mail du compte (A4).
router.post('/telephone/demande', authenticate, validateBody(demanderChangementTelephoneSchema), async (req: AuthRequest, res: Response) => {
  const data = await telephone.demanderChangementTelephone(req.user!.userId, req.body);
  res.status(200).json({ success: true, data, message: `Code envoye au ${data.telephoneMasque}` });
});
router.post('/telephone/confirmer', authenticate, validateBody(confirmerChangementTelephoneSchema), async (req: AuthRequest, res: Response) => {
  await telephone.confirmerChangementTelephone(req.user!.userId, req.user!.sessionId, req.body);
  const data = await getMe(req.user!.userId, req.user!.sessionId);
  res.status(200).json({ success: true, data, message: 'Numero de telephone change' });
});
// S1d : le code d'application du back-office. Ces adresses restent ouvertes
// au compte qui ne l'a pas encore mis en place (voir auth.middleware).
// 2026-12-28 : l'admin de structure aussi, quand le super admin l'exige.
const backOffice = requireRole(...ROLES_CODE_APPLICATION, ROLE_CODE_APPLICATION_SUR_DEMANDE);
router.get('/code-application', authenticate, backOffice, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await codeApplication.etatCodeApplication(req.user!.userId) });
});
router.post('/code-application/preparer', authenticate, backOffice, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await codeApplication.preparerCodeApplication(req.user!.userId) });
});
router.post('/code-application/activer', authenticate, backOffice, validateBody(codeApplicationSchema), async (req: AuthRequest, res: Response) => {
  const data = await codeApplication.activerCodeApplication(req.user!.userId, req.body.code as string);
  res.json({ success: true, data, message: 'Code d’application activé' });
});
router.post('/code-application/codes-secours', authenticate, backOffice, validateBody(codeApplicationSchema), async (req: AuthRequest, res: Response) => {
  const data = await codeApplication.regenererCodesSecours(req.user!.userId, req.body.code as string);
  res.json({ success: true, data, message: 'Nouveaux codes de secours créés' });
});
router.post('/forgot-password', exigerRecaptcha, validateBody(forgotPasswordSchema), forgotPasswordController);
router.post('/reset-password', validateBody(resetPasswordSchema), resetPasswordController);
// Le code recu par courriel ; limite comme /reset-password, dont il partage
// le prefixe (voir ROUTES_SENSIBLES dans index.ts).
router.post('/reset-password/verify-code', validateBody(verifierCodeResetSchema), verifierCodeResetController);

// 2026-12-30 : la connexion Google, patients seulement. Limitee comme
// /login (prefixe /api/v1/auth/google dans ROUTES_SENSIBLES, index.ts).
const patient = requireRole('PATIENT');
router.get('/google/redirection', redirectionGoogleController);
router.get('/google/retour', retourGoogleController);
router.get('/google/inscription', inscriptionGoogleDemandeeController);
router.post('/google/inscription', validateBody(inscriptionGoogleSchema), terminerInscriptionGoogleController);
router.post('/google/liaison', authenticate, patient, liaisonGoogleController);
router.delete('/google', authenticate, patient, detacherGoogleController);

export default router;
