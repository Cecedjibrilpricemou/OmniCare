// routes/metiers.routes.ts — ce que peut le compte connecte : son metier, s'il
// en a un, et ses permissions (2026-12-04). L'ecran s'en sert pour n'afficher
// que ce qui est permis ; le serveur, lui, verifie a chaque requete.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { mesPermissions } from '../services/metiers.service';
import { prisma } from '../config/prisma';

const router = Router();
router.use(authenticate);

router.get('/moi', async (req: AuthRequest, res: Response) => {
  // Le type de la structure, lu ici et non dans `mesPermissions` : celle-ci
  // sert a chaque requete gardee, et n'en a pas besoin.
  const [permissions, compte] = await Promise.all([
    mesPermissions(req.user!.userId),
    prisma.utilisateur.findUnique({ where: { id: req.user!.userId }, select: { structure: { select: { type: true } } } }),
  ]);
  res.json({ success: true, data: { ...permissions, typeStructure: compte?.structure?.type ?? null } });
});

export default router;
