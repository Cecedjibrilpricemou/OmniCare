// routes/entete-documents.routes.ts — l'en-tete des documents imprimes (lot C
// des parametres, 2026-12-15). Le responsable de la structure seul.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import * as entete from '../services/entete-documents.service';
import { enteteDocumentsSchema } from '../validators/api.schemas';

const router = Router();

router.use(authenticate, requireRole('ADMIN_STRUCTURE', 'PHARMACIEN', 'ASSUREUR'));

router.get('/', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await entete.lireEntete(req.user!) });
});

router.put('/', validateBody(enteteDocumentsSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await entete.definirEntete(req.user!, req.body) });
});

export default router;
