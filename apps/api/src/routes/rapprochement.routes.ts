import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import { traiterEcartSchema } from '../validators/api.schemas';
import * as rapprochement from '../services/rapprochement.service';
import type { RapprochementJourView, RapprochementsView } from '@baobaoheath/shared-types';

/**
 * Le rapprochement quotidien des paiements avec la passerelle (EF-08-08).
 *
 * Reserve au super administrateur, comme le registre des envois : c'est un
 * ecran d'exploitation. On y voit des operations, des montants et des
 * structures, jamais un contenu de soin.
 */
const router = Router();

router.use(authenticate);
router.use(requireRole('SUPER_ADMIN'));

router.get('/', async (_req: AuthRequest, res: Response) => {
  const data: RapprochementsView = await rapprochement.listerRapprochements();
  res.json({ success: true, data });
});

/** Marquer un ecart traite, avec ce qui a ete fait. */
router.post('/ecarts/:id/traiter', validateBody(traiterEcartSchema), async (req: AuthRequest, res: Response) => {
  await rapprochement.traiterEcart(req.user!, req.params['id'] as string, (req.body as { note: string }).note);
  res.json({ success: true, message: 'Ecart traite' });
});

/** Relancer un jour : la passerelle etait injoignable, par exemple. */
router.post('/jours/:jour/relancer', async (req: AuthRequest, res: Response) => {
  const data: RapprochementJourView | null = await rapprochement.relancerJour(req.params['jour'] as string);
  res.json({ success: true, data });
});

export default router;
