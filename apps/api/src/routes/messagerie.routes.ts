// src/routes/messagerie.routes.ts
// La messagerie interne d'une structure (2026-12-05). Chaque route part du
// porteur du jeton : sa structure, ses conversations. Une conversation qu'il
// ne peut pas lire repond comme une conversation qui n'existe pas.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import * as messagerie from '../services/messagerie.service';
import { recevoirFichierMessage } from '../middlewares/upload.middleware';
import { serveursAppel } from '../services/appels.service';
import { ValidationError } from '../utils/app-error';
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
  res.status(201).json({ success: true, data: await messagerie.envoyer(req.user!, String(req.params.id), req.body.contenu, req.body.mentions) });
});

/**
 * Lot M6a (2026-12-06) : envoyer un fichier (champ `fichier`), avec une
 * legende facultative (champ `legende`). Le type se lit dans les octets.
 */
router.post('/conversations/:id/fichiers', recevoirFichierMessage, async (req: AuthRequest, res: Response) => {
  const f = req.file;
  if (!f) throw new ValidationError('Aucun fichier recu.');
  const legende = typeof req.body?.legende === 'string' ? req.body.legende : '';
  const data = await messagerie.envoyerFichier(req.user!, String(req.params.id), { contenu: f.buffer, nom: f.originalname, type: f.mimetype ?? '' }, legende);
  res.status(201).json({ success: true, data });
});

/**
 * Lot M6b (2026-12-06) : envoyer un message vocal (champ `fichier`) et sa
 * duree en secondes (champ `duree`), 5 minutes au plus.
 */
router.post('/conversations/:id/vocaux', recevoirFichierMessage, async (req: AuthRequest, res: Response) => {
  const f = req.file;
  if (!f) throw new ValidationError('Aucun message vocal recu.');
  const duree = Number(req.body?.duree);
  const data = await messagerie.envoyerVocal(req.user!, String(req.params.id), { contenu: f.buffer, nom: f.originalname, type: f.mimetype ?? '' }, duree);
  res.status(201).json({ success: true, data });
});

/**
 * Lot M7 (2026-12-06) : les serveurs qui aident deux navigateurs a se
 * joindre pour un appel. Le mot de passe du relais expire ; jamais en cache.
 */
router.get('/appels/serveurs', (_req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ success: true, data: serveursAppel() });
});

/**
 * Lot M6a : lire un fichier joint. Dechiffre a la volee, jamais mis en cache.
 * Le type est celui reconnu a l envoi ; `nosniff` et le bac a sable
 * empechent un navigateur d en faire autre chose. Un document se telecharge ;
 * une photo, une video, un son s affichent.
 */
router.get('/fichiers/:id', async (req: AuthRequest, res: Response) => {
  const f = await messagerie.lireFichier(req.user!, String(req.params.id));
  const dispo = f.genre === 'DOCUMENT' ? 'attachment' : 'inline';
  res.setHeader('Content-Type', f.type);
  res.setHeader('Content-Length', String(f.contenu.length));
  res.setHeader('Content-Disposition', `${dispo}; filename*=UTF-8''${encodeURIComponent(f.nom)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(f.contenu);
});

// Lot 5 : supprimer un message (le sien dans l'heure ; le responsable dans le fil d'equipe).
router.delete('/conversations/:id/messages/:idMessage', async (req: AuthRequest, res: Response) => {
  await messagerie.supprimer(req.user!, String(req.params.id), String(req.params.idMessage));
  res.json({ success: true });
});

// Lot 5 : jusqu'ou chacun a recu et lu, pour les coches.
router.get('/conversations/:id/reperes', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await messagerie.reperes(req.user!, String(req.params.id)) });
});

router.post('/conversations/:id/lu', async (req: AuthRequest, res: Response) => {
  await messagerie.marquerLu(req.user!, String(req.params.id));
  res.json({ success: true });
});

router.get('/non-lus', async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: { total: await messagerie.totalNonLus(req.user!) } });
});

export default router;
