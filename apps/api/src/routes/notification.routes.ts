import { Router } from 'express';
import {
    envoyerSmsMasseController,
    getMesNotificationsController,
    compterNonLuesController,
    marquerLueController,
    toutMarquerLuController,
} from '../controllers/notification.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { modifierPreferencesNotificationSchema, notificationsQuerySchema, sendSmsMasseSchema } from '../validators/api.schemas';
import * as preferences from '../services/preferences-notification.service';
import type { AuthRequest } from '../middlewares/auth.middleware';
import type { Response } from 'express';

const router = Router();

// ─── Tous les endpoints nécessitent authentification ─────
router.use(authenticate);

// ─── Notifications in-app — tout utilisateur connecté ─────
// Consommees par la cloche des layouts web (NotificationService cote Angular).
router.get('/me', validateQuery(notificationsQuerySchema), getMesNotificationsController);
router.get('/me/non-lues', compterNonLuesController);

// P9 : mes notifications. Chacun ne lit et ne change que les siennes : le
// compte vient de la session, jamais d'un parametre.
router.get('/me/preferences', async (req: AuthRequest, res: Response) => {
  const data = await preferences.lire(req.user!.userId);
  res.json({ success: true, data });
});
router.put('/me/preferences', validateBody(modifierPreferencesNotificationSchema), async (req: AuthRequest, res: Response) => {
  const data = await preferences.modifier(req.user!.userId, req.body);
  res.json({ success: true, data, message: 'Préférences enregistrées' });
});
router.put('/tout-lire', toutMarquerLuController);
router.put('/:id/lire', marquerLueController);

// S2 : plus de SMS libre vers un numero quelconque, plus de rappel ni
// d'alerte declenches a la main sur un identifiant. Ces routes ne
// regardaient pas qui les appelait : un ASC rappelait le rendez-vous de
// n'importe quel patient, une structure ecrivait a n'importe quel numero.
// Aucun ecran ne s'en servait ; les rappels restent l'affaire des taches
// planifiees (job.service).

// ─── SMS en masse par préfecture — Admin ──────────────────
router.post(
    '/sms/masse',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    validateBody(sendSmsMasseSchema),
    envoyerSmsMasseController
);

export default router;