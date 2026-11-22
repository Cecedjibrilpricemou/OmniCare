import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import { questionAssistantSchema } from '../validators/api.schemas';
import * as assistant from '../services/assistant.service';
import type { EtatAssistantView, ReponseAssistantView } from '@baobaoheath/shared-types';

/**
 * L'assistant IA, pour tous les comptes connectes. Il aide a se servir de la
 * plateforme ; il ne lit aucun dossier et ne garde aucune conversation.
 */
const router = Router();
router.use(authenticate);

router.get('/etat', async (req: AuthRequest, res: Response) => {
  const data: EtatAssistantView = await assistant.etatAssistant(req.user!);
  res.json({ success: true, data });
});

router.post('/questions', validateBody(questionAssistantSchema), async (req: AuthRequest, res: Response) => {
  const data: ReponseAssistantView = await assistant.repondre(req.user!, req.body.messages, req.body.langue);
  res.json({ success: true, data });
});

export default router;
