import { Router, Response } from 'express';
import type { MarquerRembourseDto, RemboursementSeanceView, StatutRemboursementSeance } from '@baobaoheath/shared-types';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { listeRemboursementsSchema, marquerRembourseSchema } from '../validators/api.schemas';
import * as annulations from '../services/annulations-teleconsultation.service';

/**
 * Lot T6 (2026-12-12) : les remboursements des seances en ligne.
 *
 * L'argent des paiements en ligne arrive sur le compte Chap Chap Pay de la
 * plateforme : c'est l'administration de la plateforme qui rembourse, a la
 * main, puis le marque fait. Reserve au super administrateur, comme le
 * rapprochement des paiements. Des montants, un patient, une clinique et un
 * paiement : jamais un contenu de soin.
 */
const router = Router();

router.use(authenticate);
router.use(requireRole('SUPER_ADMIN'));

router.get('/', validateQuery(listeRemboursementsSchema), async (req: AuthRequest, res: Response) => {
  const statut = (req.query['statut'] as StatutRemboursementSeance | undefined) ?? 'A_FAIRE';
  const data: RemboursementSeanceView[] = await annulations.listerRemboursements(statut);
  res.json({ success: true, data });
});

router.post('/:id/fait', validateBody(marquerRembourseSchema), async (req: AuthRequest, res: Response) => {
  const dto = req.body as MarquerRembourseDto;
  const data: RemboursementSeanceView = await annulations.marquerRembourse(req.user!, req.params['id'] as string, dto.referenceRemboursement);
  res.json({ success: true, data, message: 'Remboursement marqué fait : le patient est prévenu' });
});

export default router;
