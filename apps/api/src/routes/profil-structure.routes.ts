// src/routes/profil-structure.routes.ts
// Le profil de la structure (2026-12-05) : le lire et le changer, par son
// responsable seul (verifie par le service ; le role PHARMACIEN couvre aussi
// le caissier, que le service refuse). Le logo garde ses routes, sous
// /apparence/logo.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import * as profil from '../services/profil-structure.service';
import * as demandesNom from '../services/demande-nom.service';
import { creerDemandeNomSchema, modifierProfilStructureSchema } from '../validators/api.schemas';

const router = Router();

router.use(authenticate, requireRole('ADMIN_STRUCTURE', 'PHARMACIEN', 'ASSUREUR'));

router.get('/', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await profil.profilStructure(req.user!) });
});

router.put('/', validateBody(modifierProfilStructureSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await profil.modifierProfilStructure(req.user!, req.body) });
});

// Le changement de nom (2026-12-31) : le responsable le demande, la
// plateforme decide. Sa derniere demande, pour en suivre l'etat.
router.get('/demande-nom', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await demandesNom.maDemandeNom(req.user!) });
});

router.post('/demande-nom', validateBody(creerDemandeNomSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await demandesNom.demanderChangementNom(req.user!, req.body) });
});

export default router;
