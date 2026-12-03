// routes/lits.routes.ts — le plan des lits, pour le personnel de
// l'etablissement (l'argent des cliniques, lot 6b, 2026-12-04).
//
// L'accueil, les infirmiers, les medecins, les sages-femmes et
// l'administrateur voient le plan ; l'accueil, les infirmiers et
// l'administrateur changent l'etat d'un lit (le menage). Les chambres et les
// lits se creent sur la page de l'administrateur (/admin-structure/chambres).
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import * as plan from '../services/plan-lits.service';
import { exigerPermission } from '../services/metiers.service';
import { changerEtatLitSchema } from '../validators/api.schemas';

const router = Router();
router.use(authenticate);

router.get('/plan', requireRole('ADMIN_STRUCTURE', 'AGENT_ACCUEIL', 'INFIRMIER', 'MEDECIN', 'SAGE_FEMME'), exigerPermission('LITS_VOIR'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await plan.planDesLits(req.user!) });
});

router.patch('/:id/etat', requireRole('ADMIN_STRUCTURE', 'AGENT_ACCUEIL', 'INFIRMIER'), exigerPermission('LITS_MENAGE'), validateBody(changerEtatLitSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await plan.changerEtatLit(req.user!, String(req.params['id']), req.body) });
});

export default router;
