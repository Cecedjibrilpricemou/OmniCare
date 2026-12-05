// src/routes/messagerie.routes.ts
// La messagerie interne d'une structure (2026-12-05). Chaque route part du
// porteur du jeton : sa structure, ses conversations. Une conversation qu'il
// ne peut pas lire repond comme une conversation qui n'existe pas.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import * as messagerie from '../services/messagerie.service';
import {
  envoyerMessageInterneSchema,
  messagesConversationQuerySchema,
  ouvrirConversationSchema,
  rechercheColleguesQuerySchema,
} from '../validators/api.schemas';

const router = Router();

router.use(authenticate, requireRole(...messagerie.ROLES_MESSAGERIE));

router.get('/collegues', validateQuery(rechercheColleguesQuerySchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await messagerie.collegues(req.user!, req.query.q as string | undefined) });
});

router.get('/conversations', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await messagerie.mesConversations(req.user!) });
});

router.post('/conversations', validateBody(ouvrirConversationSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await messagerie.ouvrirConversation(req.user!, req.body.idCollegue) });
});

router.get('/conversations/:id/messages', validateQuery(messagesConversationQuerySchema), async (req: AuthRequest, res: Response) => {
  const avant = req.query.avant ? new Date(String(req.query.avant)) : undefined;
  res.json({ success: true, data: await messagerie.messages(req.user!, String(req.params.id), avant) });
});

router.post('/conversations/:id/messages', validateBody(envoyerMessageInterneSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await messagerie.envoyer(req.user!, String(req.params.id), req.body.contenu) });
});

router.post('/conversations/:id/lu', async (req: AuthRequest, res: Response) => {
  await messagerie.marquerLu(req.user!, String(req.params.id));
  res.json({ success: true });
});

router.get('/non-lus', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: { total: await messagerie.totalNonLus(req.user!) } });
});

export default router;
