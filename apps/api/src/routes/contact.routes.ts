import { Router, type Request, type Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import {
  envoyerMessageContactSchema,
  filtreMessagesContactSchema,
  modifierMessageContactSchema,
} from '../validators/api.schemas';
import * as contact from '../services/contact.service';
import { exigerRecaptcha } from '../middlewares/recaptcha.middleware';
import type {
  EnvoyerMessageContactDto,
  FiltreMessagesContact,
  MessageContactView,
  ModifierMessageContactDto,
  PageMessagesContactView,
} from '@baobaoheath/shared-types';

/**
 * Le formulaire de contact de la page d'accueil, et sa boite de reception.
 *
 * L'envoi est public : le visiteur n'a pas de compte. Il est limite a cinq
 * par heure et par adresse (index.ts). La lecture est au super administrateur
 * seul.
 */
const router = Router();

router.post('/', exigerRecaptcha, validateBody(envoyerMessageContactSchema), async (req: Request, res: Response) => {
  await contact.recevoir(req.body as EnvoyerMessageContactDto);
  res.status(201).json({ success: true, message: 'Message reçu' });
});

router.use(authenticate);
router.use(requireRole('SUPER_ADMIN'));

router.get('/messages', validateQuery(filtreMessagesContactSchema), async (req: AuthRequest, res: Response) => {
  const q = req.query as { filtre?: FiltreMessagesContact; page?: number; limit?: number };
  const data: PageMessagesContactView = await contact.lister(q.filtre, q.page, q.limit);
  res.json({ success: true, data });
});

/** Ouvrir un message : il passe en lu. */
router.get('/messages/:id', async (req: AuthRequest, res: Response) => {
  const data: MessageContactView = await contact.lire(req.params['id'] as string);
  res.json({ success: true, data });
});

router.patch('/messages/:id', validateBody(modifierMessageContactSchema), async (req: AuthRequest, res: Response) => {
  const data: MessageContactView = await contact.modifier(req.params['id'] as string, req.body as ModifierMessageContactDto);
  res.json({ success: true, data });
});

export default router;
