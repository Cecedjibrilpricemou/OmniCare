// routes/appareils-personnel.routes.ts — les appareils connectes du personnel
// (lot C des parametres, 2026-12-15). Le responsable de la structure seul :
// le service verifie qu'il l'est, et que la session vise son personnel.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import * as appareils from '../services/appareils-personnel.service';

const router = Router();

router.use(authenticate, requireRole('ADMIN_STRUCTURE', 'PHARMACIEN', 'ASSUREUR'));

router.get('/', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await appareils.appareilsDuPersonnel(req.user!) });
});

router.delete('/sessions/:id', async (req: AuthRequest, res: Response) => {
  await appareils.fermerSessionDuPersonnel(req.user!, String(req.params.id));
  res.json({ success: true, data: null });
});

router.post('/:idUtilisateur/deconnecter', async (req: AuthRequest, res: Response) => {
  const fermees = await appareils.deconnecterMembre(req.user!, String(req.params.idUtilisateur));
  res.json({ success: true, data: { fermees } });
});

export default router;
