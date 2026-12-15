// src/routes/notifications-structure.routes.ts — ce que la structure recoit
// par courriel (lot B des parametres, 2026-12-15). Le responsable seul : le
// role PHARMACIEN couvre aussi l'adjoint et le caissier, le service verifie
// le titulaire.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import * as notifications from '../services/notifications-structure.service';
import { notificationsStructureSchema } from '../validators/api.schemas';

const router = Router();

router.use(authenticate);

router.get('/', requireRole('ADMIN_STRUCTURE', 'PHARMACIEN', 'ASSUREUR'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await notifications.lireNotifications(req.user!) });
});

router.put('/', requireRole('ADMIN_STRUCTURE', 'PHARMACIEN', 'ASSUREUR'), validateBody(notificationsStructureSchema),
  async (req: AuthRequest, res: Response) => {
    res.json({ success: true, data: await notifications.definirNotifications(req.user!, req.body) });
  });

export default router;
