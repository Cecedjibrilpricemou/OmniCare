import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import {
  ajouterVisitePrenataleSchema,
  enregistrerAccouchementSchema,
  interrompreGrossesseSchema,
  ouvrirGrossesseSchema,
} from '../validators/api.schemas';
import * as maternite from '../services/maternite.service';

/**
 * A4 (2026-12-26) : la maternite. La sage-femme et le medecin suivent les
 * grossesses de leur etablissement ; la patiente lit les siennes. L'accueil
 * et l'administration n'ont aucune route ici (secret medical).
 */
const router = Router();

router.use(authenticate);

router.get('/mes-grossesses', requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await maternite.mesGrossesses(req.user!) });
});

router.use(requireRole('SAGE_FEMME', 'MEDECIN'));

router.get('/grossesses', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await maternite.grossessesEnCours(req.user!) });
});

router.post('/grossesses', validateBody(ouvrirGrossesseSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await maternite.ouvrirGrossesse(req.user!, req.body), message: 'Dossier de grossesse ouvert' });
});

router.get('/grossesses/:id', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await maternite.dossier(req.user!, String(req.params.id)) });
});

router.post('/grossesses/:id/visites', validateBody(ajouterVisitePrenataleSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await maternite.ajouterVisite(req.user!, String(req.params.id), req.body), message: 'Visite notee' });
});

router.post('/grossesses/:id/accouchement', validateBody(enregistrerAccouchementSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await maternite.enregistrerAccouchement(req.user!, String(req.params.id), req.body), message: 'Accouchement enregistre' });
});

router.post('/grossesses/:id/interrompre', validateBody(interrompreGrossesseSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await maternite.interrompreGrossesse(req.user!, String(req.params.id), req.body.motif), message: 'Dossier clos' });
});

export default router;
