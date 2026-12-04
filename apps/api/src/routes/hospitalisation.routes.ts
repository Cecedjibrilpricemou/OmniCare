// routes/hospitalisation.routes.ts — l'hospitalisation (l'argent des
// cliniques, lot 7a, 2026-12-04).
//
// Le medecin ou la sage-femme decide d'hospitaliser et decide la sortie ;
// l'accueil, l'infirmier ou l'administrateur installe et transfere. Tous
// voient les hospitalisations de leur etablissement : le nom et le lit, jamais
// le motif.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import * as hospitalisation from '../services/hospitalisation.service';
import { exigerPermission } from '../services/metiers.service';
import { hospitaliserSchema, installerSejourSchema, sortieSejourSchema } from '../validators/api.schemas';

const router = Router();
router.use(authenticate);

const PRATICIENS = requireRole('MEDECIN', 'SAGE_FEMME');
const LECTEURS = requireRole('MEDECIN', 'SAGE_FEMME', 'AGENT_ACCUEIL', 'INFIRMIER', 'ADMIN_STRUCTURE');
const INSTALLATEURS = [requireRole('AGENT_ACCUEIL', 'INFIRMIER', 'ADMIN_STRUCTURE'), exigerPermission('HOSPI_INSTALLER')];

router.get('/', LECTEURS, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await hospitalisation.lister(req.user!, { miens: req.query['miens'] === '1' }) });
});

router.get('/visites/:idEpisode', LECTEURS, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await hospitalisation.sejourDeLaVisite(req.user!, String(req.params['idEpisode'])) });
});

router.post('/visites/:idEpisode', PRATICIENS, validateBody(hospitaliserSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await hospitalisation.hospitaliser(req.user!, String(req.params['idEpisode']), req.body) });
});

router.post('/:id/annuler', requireRole('MEDECIN', 'SAGE_FEMME', 'ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await hospitalisation.annuler(req.user!, String(req.params['id'])) });
});

router.post('/:id/installer', ...INSTALLATEURS, validateBody(installerSejourSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await hospitalisation.installer(req.user!, String(req.params['id']), req.body) });
});

router.post('/:id/transferer', ...INSTALLATEURS, validateBody(installerSejourSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await hospitalisation.transferer(req.user!, String(req.params['id']), req.body) });
});

router.post('/:id/sortie', PRATICIENS, validateBody(sortieSejourSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await hospitalisation.sortie(req.user!, String(req.params['id']), req.body) });
});

export default router;
