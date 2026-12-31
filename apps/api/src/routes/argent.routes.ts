// R1 / R2 (2026-12-26) : la commission, le compte de reversement, le releve.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import {
  ajouterRegularisationSchema,
  changerCompteReversementSchema,
  fixerCommissionSchema,
  moisQuerySchema,
  periodeBilanQuerySchema,
} from '../validators/api.schemas';
import * as argent from '../services/argent.service';
import * as bilans from '../services/bilan-argent.service';

const router = Router();
router.use(authenticate);

// Le responsable : le directeur, ou le titulaire de la pharmacie (verifie par le service).
const responsable = requireRole('ADMIN_STRUCTURE', 'PHARMACIEN');
router.get('/compte', responsable, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.monCompte(req.user!) });
});
router.put('/compte', responsable, validateBody(changerCompteReversementSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.changerCompte(req.user!, req.body), message: 'Nouveau numero enregistre : il servira dans 48 h' });
});
router.get('/releves', responsable, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.mesReleves(req.user!) });
});
router.get('/releves/:mois', responsable, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.monReleve(req.user!, String(req.params['mois'])) });
});

// Le super admin.
const superAdmin = requireRole('SUPER_ADMIN');
router.get('/admin/commissions', superAdmin, async (_req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.commissions() });
});
router.post('/admin/commissions', superAdmin, validateBody(fixerCommissionSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.fixerCommission(req.user!, req.body), message: 'Taux enregistre' });
});
router.get('/admin/releves', superAdmin, validateQuery(moisQuerySchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.relevesDuMois(String(req.query['mois'])) });
});
router.get('/admin/releves/:mois/:idStructure', superAdmin, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.releveAdmin(String(req.params['idStructure']), String(req.params['mois'])) });
});
router.post('/admin/releves/:mois/arreter', superAdmin, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await argent.arreterMois(req.user!, String(req.params['mois'])), message: 'Releves arretes' });
});
// Les bilans (2026-12-31) : lecture seule, un mois, un trimestre ou une annee.
router.get('/admin/bilans', superAdmin, validateQuery(periodeBilanQuerySchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await bilans.bilanStructures(String(req.query['periode'])) });
});
router.get('/admin/bilans/:idStructure', superAdmin, validateQuery(periodeBilanQuerySchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await bilans.bilanStructure(String(req.params['idStructure']), String(req.query['periode'])) });
});
router.post('/admin/regularisations', superAdmin, validateBody(ajouterRegularisationSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await argent.ajouterRegularisation(req.user!, req.body), message: 'Regularisation enregistree' });
});

export default router;
