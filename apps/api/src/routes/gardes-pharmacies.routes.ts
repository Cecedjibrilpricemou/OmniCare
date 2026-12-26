import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { gardesPourLAdmin } from '../services/gardes-pharmacie.service';
import type { GardesAdminView } from '@baobaoheath/shared-types';

/**
 * A2 (2026-12-26) : les gardes des pharmacies, ce soir et les 7 jours
 * suivants, par prefecture. Lecture seule : chaque pharmacie declare ses
 * gardes, l'administration nationale regarde seulement ou il manque une garde.
 */
const router = Router();

router.use(authenticate);
router.use(requireRole('ADMIN_NATIONAL', 'SUPER_ADMIN'));

router.get('/', async (_req: AuthRequest, res: Response) => {
  const data: GardesAdminView = await gardesPourLAdmin();
  res.json({ success: true, data });
});

export default router;
