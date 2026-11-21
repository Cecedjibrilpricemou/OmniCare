import { Router } from 'express';
import {
    envoyerSmsController,
    envoyerRappelRendezVousController,
    envoyerAlerteStockController,
    envoyerNotificationReferencementController,
    envoyerRappelVaccinationController,
    envoyerSmsMasseController,
    verifierRappelsController,
    getMesNotificationsController,
    compterNonLuesController,
    marquerLueController,
    toutMarquerLuController,
} from '../controllers/notification.controller';
import { authenticate } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { modifierPreferencesNotificationSchema, notificationsQuerySchema, sendSmsSchema, sendSmsMasseSchema } from '../validators/api.schemas';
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

// ─── SMS personnalisé — Admin uniquement ──────────────────
router.post(
    '/sms',
    requireRole('ADMIN_STRUCTURE', 'ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    validateBody(sendSmsSchema),
    envoyerSmsController
);

// ─── SMS en masse par préfecture — Admin ──────────────────
router.post(
    '/sms/masse',
    requireRole('ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    validateBody(sendSmsMasseSchema),
    envoyerSmsMasseController
);

// ─── Rappel rendez-vous — ASC ─────────────────────────────
router.post(
    '/rappel/rendez-vous/:id',
    requireRole('ASC', 'ASC_SUPERVISOR'),
    envoyerRappelRendezVousController
);

// ─── Rappel vaccination — ASC / Médecin ───────────────────
router.post(
    '/rappel/vaccination/:id',
    requireRole('ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME'),
    envoyerRappelVaccinationController
);

// ─── Alerte stock — ASC ───────────────────────────────────
router.post(
    '/alerte/stock/:id',
    requireRole('ASC', 'ASC_SUPERVISOR'),
    envoyerAlerteStockController
);

// ─── Notification référencement — Médecin ─────────────────
router.post(
    '/referencement/:id',
    requireRole('MEDECIN', 'SAGE_FEMME'),
    envoyerNotificationReferencementController
);

// ─── Vérifier rappels à envoyer — Admin ───────────────────
router.get(
    '/rappels/verifier',
    requireRole('ADMIN_STRUCTURE', 'ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'),
    verifierRappelsController
);

export default router;