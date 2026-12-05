// routes/boite-structure.routes.ts — la boite de la structure (messagerie,
// lot 3, 2026-12-05).
//
// Le formulaire est public : le visiteur n'a pas de compte. Son envoi est
// limite a cinq par heure et par adresse (index.ts). La lecture et la reponse
// sont au responsable de la structure et aux metiers qui ont recu la
// delegation BOITE_STRUCTURE : le service le verifie.
import { Router, type Request, type Response } from 'express';
import type {
  EcrireStructureDto,
  FiltreMessagesContact,
  MessageStructureView,
  ModifierMessageContactDto,
  PageBoiteStructureView,
  StructureBoitePubliqueView,
} from '@baobaoheath/shared-types';

import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import * as boite from '../services/boite-structure.service';
import {
  ecrireStructureSchema,
  filtreMessagesContactSchema,
  modifierMessageContactSchema,
  repondreMessageStructureSchema,
} from '../validators/api.schemas';

const router = Router();

/** Le nom de la structure, en tete du formulaire : ce que la carte montre deja. */
router.get('/public/:id', async (req: Request, res: Response) => {
  const data: StructureBoitePubliqueView = await boite.structurePublique(String(req.params['id']));
  res.json({ success: true, data });
});

router.post('/public/:id', validateBody(ecrireStructureSchema), async (req: Request, res: Response) => {
  await boite.ecrire(String(req.params['id']), req.body as EcrireStructureDto);
  res.status(201).json({ success: true, message: 'Message envoyé' });
});

router.use(authenticate);
router.use(requireRole(...boite.ROLES_BOITE));

router.get('/messages', validateQuery(filtreMessagesContactSchema), async (req: AuthRequest, res: Response) => {
  const q = req.query as { filtre?: FiltreMessagesContact; page?: number; limit?: number };
  const data: PageBoiteStructureView = await boite.lister(req.user!, q.filtre, q.page, q.limit);
  res.json({ success: true, data });
});

/** Ouvrir un message : il passe en lu. */
router.get('/messages/:id', async (req: AuthRequest, res: Response) => {
  const data: MessageStructureView = await boite.lire(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

router.patch('/messages/:id', validateBody(modifierMessageContactSchema), async (req: AuthRequest, res: Response) => {
  const data: MessageStructureView = await boite.modifier(req.user!, req.params['id'] as string, req.body as ModifierMessageContactDto);
  res.json({ success: true, data });
});

router.post('/messages/:id/reponses', validateBody(repondreMessageStructureSchema), async (req: AuthRequest, res: Response) => {
  const data: MessageStructureView = await boite.repondre(req.user!, req.params['id'] as string, req.body.contenu as string);
  res.status(201).json({ success: true, data, message: 'Réponse envoyée' });
});

export default router;
