import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { annulerDocumentMedicalSchema, creerDocumentMedicalSchema, documentsDuQuerySchema } from '../validators/api.schemas';
import * as documents from '../services/documents-medicaux.service';

/**
 * A3 (2026-12-26) : compte rendu de sortie, certificat medical, arret de
 * travail. Le medecin et la sage-femme ecrivent ; le patient lit les siens.
 * L'administration et l'accueil n'ont aucune route ici (secret medical).
 */
const router = Router();

router.use(authenticate);

router.get('/mes-documents', requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await documents.mesDocuments(req.user!) });
});

router.get('/', requireRole('MEDECIN', 'SAGE_FEMME'), validateQuery(documentsDuQuerySchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await documents.documentsDu(req.user!, req.query as { idSejour?: string; idEpisode?: string; idConsultation?: string }) });
});

router.post('/', requireRole('MEDECIN', 'SAGE_FEMME'), validateBody(creerDocumentMedicalSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await documents.creerDocument(req.user!, req.body), message: 'Document signe' });
});

router.get('/:id/document', requireRole('PATIENT', 'MEDECIN', 'SAGE_FEMME'), async (req: AuthRequest, res: Response) => {
  const html = await documents.documentImprimable(req.user!, String(req.params.id));
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type('html').send(html);
});

router.post('/:id/annuler', requireRole('MEDECIN', 'SAGE_FEMME'), validateBody(annulerDocumentMedicalSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await documents.annulerDocument(req.user!, String(req.params.id), req.body.motif), message: 'Document annule' });
});

export default router;
