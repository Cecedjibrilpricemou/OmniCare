// routes/export-structure.routes.ts — les donnees de la structure en CSV
// (lot C des parametres, 2026-12-15). Le responsable seul, pour la sienne :
// le service le verifie et note chaque export au journal d'audit.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateQuery } from '../middlewares/validate.middleware';
import * as exportStructure from '../services/export-structure.service';
import { exportStructureQuerySchema } from '../validators/api.schemas';

const router = Router();

router.use(authenticate, requireRole('ADMIN_STRUCTURE', 'PHARMACIEN', 'ASSUREUR'));

router.get('/', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await exportStructure.rubriquesExport(req.user!) });
});

router.get('/:rubrique', validateQuery(exportStructureQuerySchema), async (req: AuthRequest, res: Response) => {
  const { du, au } = req.query as { du?: string; au?: string };
  const { contenu, nomFichier } = await exportStructure.exporterRubrique(req.user!, String(req.params.rubrique), du, au);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${nomFichier}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(contenu);
});

export default router;
