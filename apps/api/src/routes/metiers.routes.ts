// routes/metiers.routes.ts — ce que peut le compte connecte : son metier, s'il
// en a un, et ses permissions (2026-12-04). L'ecran s'en sert pour n'afficher
// que ce qui est permis ; le serveur, lui, verifie a chaque requete.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { mesPermissions } from '../services/metiers.service';

const router = Router();
router.use(authenticate);

router.get('/moi', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await mesPermissions(req.user!.userId) });
});

export default router;
