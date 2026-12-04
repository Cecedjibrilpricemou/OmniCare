// routes/stock-clinique.routes.ts — le stock de la clinique (lot 9a,
// 2026-12-04) : l'administrateur, ou un metier qui en a recu la delegation.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import { gardeGestion } from '../services/metiers.service';
import * as stock from '../services/stock-clinique.service';
import * as stockSoins from '../services/stock-soins.service';
import { receptionStockSchema, reglerStockSchema } from '../validators/api.schemas';

const router = Router();
router.use(authenticate);
const GARDE = gardeGestion('GESTION_STOCK');

router.get('/', GARDE, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await stock.lister(req.user!) });
});

router.get('/catalogue', GARDE, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await stock.chercherCatalogue(req.user!, String(req.query['q'] ?? '').slice(0, 80)) });
});

router.post('/receptions', GARDE, validateBody(receptionStockSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await stock.recevoir(req.user!, req.body) });
});

// Lot 9b : les prises donnees sans stock, a sortir au retour du stock.
router.get('/a-regulariser', GARDE, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await stockSoins.aRegulariser(req.user!) });
});

router.post('/a-regulariser/:id', GARDE, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await stockSoins.regulariser(req.user!, String(req.params['id'])) });
});

router.patch('/:id', GARDE, validateBody(reglerStockSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await stock.regler(req.user!, String(req.params['id']), req.body) });
});

export default router;
