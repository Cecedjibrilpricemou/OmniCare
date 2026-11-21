import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateQuery } from '../middlewares/validate.middleware';
import { filtreEnvoisSchema } from '../validators/api.schemas';
import * as envois from '../services/relance-envois.service';
import type { EnvoiSortantView, FiltreEnvoisDto, PageEnvoisView } from '@baobaoheath/shared-types';

/**
 * Le registre des envois (P9) : les SMS et courriels sortis de la plateforme,
 * et ceux qui ne sont pas partis.
 *
 * Reserve au super administrateur : c'est un ecran d'exploitation, celui de
 * la personne qui regle l'expedition dans les parametres. On y voit des
 * destinataires, jamais un contenu de soin - il n'y en a pas dans un message
 * sortant (EF-11-02) - ni un message sensible, qui n'est pas conserve.
 */
const router = Router();

router.use(authenticate);
router.use(requireRole('SUPER_ADMIN'));

router.get('/', validateQuery(filtreEnvoisSchema), async (req: AuthRequest, res: Response) => {
  const data: PageEnvoisView = await envois.listerEnvois(req.query as FiltreEnvoisDto);
  res.json({ success: true, data });
});

/** Renvoyer a la main un message en echec ou abandonne. */
router.post('/:id/renvoyer', async (req: AuthRequest, res: Response) => {
  const data: EnvoiSortantView = await envois.renvoyer(req.params['id'] as string);
  res.json({ success: true, data, message: 'Message renvoyé' });
});

export default router;
