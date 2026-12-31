// src/routes/demande-nom.routes.ts
//
// Les demandes de changement de nom des structures (2026-12-31), pour le
// super admin seul : il les voit toutes, valide ou refuse. Le renommage
// direct d'une structure est sous /admin-structure/structures/:id/nom.
import { Router, Response } from 'express';
import type { DemandeNomView, StatutDemandeNom } from '@baobaoheath/shared-types';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import * as demandes from '../services/demande-nom.service';
import { accepterDemandeNomSchema, filtreDemandesNomSchema, refuserDemandeNomSchema } from '../validators/api.schemas';

const router = Router();
router.use(authenticate, requireRole('SUPER_ADMIN'));

router.get('/', validateQuery(filtreDemandesNomSchema), async (req: AuthRequest, res: Response) => {
  const statut = (req.query as { statut?: StatutDemandeNom }).statut;
  const data: DemandeNomView[] = await demandes.listerDemandesNom(statut);
  res.json({ success: true, data });
});

router.get('/en-attente', async (_req: AuthRequest, res: Response) => {
  res.json({ success: true, data: { nombre: await demandes.compterDemandesNomEnAttente() } });
});

router.post('/:id/accepter', validateBody(accepterDemandeNomSchema), async (req: AuthRequest, res: Response) => {
  const data = await demandes.accepterDemandeNom(req.user!, String(req.params['id']), req.body);
  res.json({ success: true, data, message: 'Nom changé' });
});

router.post('/:id/refuser', validateBody(refuserDemandeNomSchema), async (req: AuthRequest, res: Response) => {
  const data = await demandes.refuserDemandeNom(req.user!, String(req.params['id']), req.body.motif);
  res.json({ success: true, data, message: 'Demande refusée' });
});

export default router;
