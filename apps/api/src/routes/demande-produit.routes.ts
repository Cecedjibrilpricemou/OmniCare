import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireOfficineRole, requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import {
  accepterDemandeProduitSchema,
  creerDemandeProduitSchema,
  filtreDemandesProduitSchema,
  refuserDemandeProduitSchema,
} from '../validators/api.schemas';
import * as demandes from '../services/demande-produit.service';
import type { DemandeProduitView, StatutDemandeProduit } from '@baobaoheath/shared-types';

/**
 * Les demandes d'ajout d'un medicament au catalogue national.
 *
 * La pharmacie demande - son titulaire ou un pharmacien adjoint, pas le
 * caissier ; sa pharmacie se deduit du compte connecte. Le super admin seul
 * decide, puisque le produit entre au catalogue de tout le pays.
 */
const router = Router();
router.use(authenticate);

const pharmacien = [requireRole('PHARMACIEN'), requireOfficineRole('TITULAIRE', 'ADJOINT')];

router.post('/', ...pharmacien, validateBody(creerDemandeProduitSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeProduitView = await demandes.creerDemande(req.user!, req.body);
  res.status(201).json({ success: true, data, message: `Demande ${data.numero} envoyée` });
});

router.get('/miennes', ...pharmacien, async (req: AuthRequest, res: Response) => {
  const data: DemandeProduitView[] = await demandes.mesDemandes(req.user!);
  res.json({ success: true, data });
});

router.get('/', requireRole('SUPER_ADMIN'), validateQuery(filtreDemandesProduitSchema), async (req: AuthRequest, res: Response) => {
  const statut = (req.query as { statut?: StatutDemandeProduit }).statut;
  const data: DemandeProduitView[] = await demandes.listerPourAdmin(statut);
  res.json({ success: true, data });
});

router.post('/:id/accepter', requireRole('SUPER_ADMIN'), validateBody(accepterDemandeProduitSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeProduitView = await demandes.accepter(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Demande acceptée' });
});

router.post('/:id/refuser', requireRole('SUPER_ADMIN'), validateBody(refuserDemandeProduitSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeProduitView = await demandes.refuser(req.user!, req.params['id'] as string, req.body.motif);
  res.json({ success: true, data, message: 'Demande refusée' });
});

export default router;
