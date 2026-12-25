// src/routes/laboratoire.routes.ts
// P2 — Laboratoire (EF-04) : file des demandes, prelevement, resultats,
// validation par le laborantin, compte rendu. Reserve au personnel du laboratoire.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { sansValeursDAnalysePour } from '../middlewares/secret-medical.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { exigerPermission } from '../services/metiers.service';
import * as plateau from '../services/plateau-technique.service';
import * as labo from '../services/laboratoire.service';
import * as papier from '../services/ordonnance-papier.service';
import { creerPatientAuComptoir, rechercherPatients } from '../services/hopital.service';
import { recevoirPhotoOrdonnance } from '../middlewares/upload.middleware';
import {
  declarerPlateauSchema,
  enregistrerPrelevementSchema,
  fileLaboQuerySchema,
  planifierPrelevementSchema,
  saisirResultatsSchema,
  validerResultatsSchema,
  redirigerDemandeSchema,
  choixRedirectionQuerySchema,
  confierDemandeSchema,
  creerOrdonnancePapierSchema,
  annulerOrdonnancePapierSchema,
  recherchePatientLaboQuerySchema,
  creerPatientComptoirSchema,
} from '../validators/api.schemas';
import type { ChoixLaboratoiresView, DemandeAnalyseView, FiltreConfiee, LaborantinView, PatientCreeComptoirView, PatientRechercheView, PlateauTechniqueView, ScanLaboratoireView, TableauDeBordLaboView } from '@baobaoheath/shared-types';

const router = Router();

router.use(authenticate);
// Lot O1 (2026-12-05) : l'accueil de la structure voit aussi les demandes
// recues, pour les confier a un laborantin et accuser leur reception - si son
// metier le lui laisse. Il ne preleve pas, ne renvoie pas, ne saisit rien.
router.use(requireRole('TECHNICIEN_LABO', 'ADMIN_STRUCTURE', 'AGENT_ACCUEIL'));
router.use(exigerPermission('ACCUEIL_LABO'));
// L'administration voit l'activite du laboratoire (plateau, file, delais),
// jamais les valeurs : elles sont au laborantin qui les produit et au medecin
// qui les lit. L'accueil non plus.
router.use(sansValeursDAnalysePour('ADMIN_STRUCTURE', 'AGENT_ACCUEIL'));

/** Le geste du laboratoire lui-meme : pas l'accueil. */
const PERSONNEL_LABO = requireRole('TECHNICIEN_LABO', 'ADMIN_STRUCTURE');

// ── Scan du QR patient au comptoir ───────────────────────────────────
// Même geste que côté pharmacie, fenêtre différente : le laborantin voit ce
// qui reste à faire pour ce patient dans SON laboratoire, et rien d'autre.
/**
 * Le plateau technique : ce que ce laboratoire realise.
 *
 * **Tant que rien n'est declare, tout est repute realisable.** Sans cette
 * regle, toutes les structures existantes disparaitraient des listes des
 * medecins le jour du deploiement. L'ecran doit le dire, sinon le premier qui
 * coche un seul examen croira avoir ajoute alors qu'il aura restreint.
 */
router.get('/plateau-technique', async (req: AuthRequest, res: Response) => {
  const data: PlateauTechniqueView = await plateau.plateauDeMaStructure(req.user!);
  res.json({ success: true, data });
});

/**
 * La declaration complete, en un geste : on remplace l'ensemble plutot que de
 * modifier ligne a ligne. Un plateau technique se lit comme un tout, et une
 * declaration partielle laisserait des lignes dont personne ne saurait si
 * elles valent encore.
 */
router.put('/plateau-technique', PERSONNEL_LABO, validateBody(declarerPlateauSchema), async (req: AuthRequest, res: Response) => {
  const data: PlateauTechniqueView = await plateau.declarerPlateau(req.user!, req.body);
  res.json({ success: true, data });
});

router.get('/scan/:qrCode', async (req: AuthRequest, res: Response) => {
  const data: ScanLaboratoireView = await labo.scanPatient(req.user!, req.params['qrCode'] as string);
  res.json({ success: true, data });
});

router.get('/tableau-de-bord', async (req: AuthRequest, res: Response) => {
  const data: TableauDeBordLaboView = await labo.tableauDeBord(req.user!);
  res.json({ success: true, data });
});

// ── File des demandes (EF-04-01) ──────────────────────────────────────
router.get('/demandes', validateQuery(fileLaboQuerySchema), async (req: AuthRequest, res: Response) => {
  const { statut, q, confiee, page, limit } = req.query as { statut?: string; q?: string; confiee?: FiltreConfiee; page?: number; limit?: number };
  const data = await labo.fileDesDemandes(req.user!, { statut, q, confiee, page: page ?? 1, limit: limit ?? 20 });
  res.json({ success: true, data });
});

router.get('/demandes/:id', async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await labo.getDemande(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

router.post('/demandes/:id/reception', async (req: AuthRequest, res: Response) => {
  const data = await labo.accuserReception(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

// ── Lot O1 (2026-12-05) : confier une demande a un laborantin ─────────
// Un seul laborantin a la fois ; le changer demande un motif.
router.get('/laborantins', requireRole('ADMIN_STRUCTURE', 'AGENT_ACCUEIL'), async (req: AuthRequest, res: Response) => {
  const data: LaborantinView[] = await labo.laborantins(req.user!);
  res.json({ success: true, data });
});

router.post('/demandes/:id/confier', requireRole('ADMIN_STRUCTURE', 'AGENT_ACCUEIL'), validateBody(confierDemandeSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await labo.confierDemande(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Demande confiee' });
});

// La nuit, sans accueil : le laborantin prend une demande que personne n'a.
router.post('/demandes/:id/prendre', requireRole('TECHNICIEN_LABO'), async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await labo.prendreDemande(req.user!, req.params['id'] as string);
  res.json({ success: true, data, message: 'Demande prise' });
});

// ── Renvoyer vers un autre laboratoire (2026-11-28) ───────────────────
// Avant le prelevement, avec un motif, vers la plateforme seulement.
router.get('/demandes/:id/laboratoires', PERSONNEL_LABO, validateQuery(choixRedirectionQuerySchema), async (req: AuthRequest, res: Response) => {
  const { toutLePays } = req.query as unknown as { toutLePays: boolean };
  const data: ChoixLaboratoiresView = await labo.laboratoiresPourRedirection(req.user!, req.params['id'] as string, toutLePays);
  res.json({ success: true, data });
});

router.post('/demandes/:id/redirection', PERSONNEL_LABO, validateBody(redirigerDemandeSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await labo.redirigerDemande(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Demande redirigee' });
});

// ── Prelevement (EF-04-02, EF-04-03) ──────────────────────────────────
router.post('/demandes/:id/prelevement/planifier', PERSONNEL_LABO, validateBody(planifierPrelevementSchema), async (req: AuthRequest, res: Response) => {
  const data = await labo.planifierPrelevement(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data });
});

router.post('/demandes/:id/prelevement', PERSONNEL_LABO, validateBody(enregistrerPrelevementSchema), async (req: AuthRequest, res: Response) => {
  const data = await labo.enregistrerPrelevement(req.user!, req.params['id'] as string, req.body);
  res.status(201).json({ success: true, data });
});

// ── Resultats : saisie ou import (EF-04-04, EF-04-06) ─────────────────
router.put('/demandes/:id/resultats', requireRole('TECHNICIEN_LABO'), validateBody(saisirResultatsSchema), async (req: AuthRequest, res: Response) => {
  const data = await labo.saisirResultats(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data });
});

// ── Validation nominative du laborantin (EF-04-05) ────────────────────
// Le role BIOLOGISTE a ete supprime le 2026-09-30 (addendum, point 4) : il
// n'y a pas de biologiste dans ces laboratoires. La validation reste
// bloquante et nominative — quelqu'un continue de signer.
router.post('/demandes/:id/valider', requireRole('TECHNICIEN_LABO'), validateBody(validerResultatsSchema), async (req: AuthRequest, res: Response) => {
  const data = await labo.validerResultats(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data });
});

// ── Compte rendu imprimable ───────────────────────────────────────────
// Il porte les valeurs : au laborantin seul (le medecin passe par /resultats).
router.get('/demandes/:id/compte-rendu', requireRole('TECHNICIEN_LABO'), async (req: AuthRequest, res: Response) => {
  const html = await labo.compteRenduLabo(req.user!, req.params['id'] as string);
  res.type('html').send(html);
});

// ── A1 (suite, 2026-12-25) : l'ordonnance papier au laboratoire autonome ─
// Le laborantin ou le directeur saisit l'ordonnance que le patient apporte.
// Le patient se cherche ou se cree au comptoir, comme a l'accueil d'un hopital.
router.get('/patients', PERSONNEL_LABO, validateQuery(recherchePatientLaboQuerySchema), async (req: AuthRequest, res: Response) => {
  await papier.laboratoireAutonome(req.user!);
  const data: PatientRechercheView[] = await rechercherPatients(req.user!, req.query['q'] as string);
  res.json({ success: true, data });
});

/**
 * Le dossier d'un patient sans compte. Avec une adresse e-mail, ses acces lui
 * sont envoyes ; sinon le mot de passe temporaire est rendu une seule fois,
 * pour etre remis. Le laboratoire ne devient pas sa structure de suivi.
 */
router.post('/patients', PERSONNEL_LABO, validateBody(creerPatientComptoirSchema), async (req: AuthRequest, res: Response) => {
  await papier.laboratoireAutonome(req.user!);
  const data: PatientCreeComptoirView = await creerPatientAuComptoir(req.user!, req.body, { rattacher: false });
  res.status(201).json({ success: true, data });
});

router.post('/ordonnances-papier', PERSONNEL_LABO, validateBody(creerOrdonnancePapierSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await papier.creerOrdonnancePapier(req.user!, req.body);
  res.status(201).json({ success: true, data, message: 'Ordonnance papier enregistree' });
});

router.post('/demandes/:id/photo-ordonnance', PERSONNEL_LABO, recevoirPhotoOrdonnance, async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await papier.joindrePhotoOrdonnance(req.user!, req.params['id'] as string, req.file);
  res.json({ success: true, data, message: 'Photo jointe' });
});

// La photo reste au laboratoire : ni le patient, ni l'administration ne la voient ailleurs.
router.get('/demandes/:id/photo-ordonnance', PERSONNEL_LABO, async (req: AuthRequest, res: Response) => {
  const { contenu, type } = await papier.lirePhotoOrdonnance(req.user!, req.params['id'] as string);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.type(type).send(contenu);
});

router.post('/demandes/:id/annuler', PERSONNEL_LABO, validateBody(annulerOrdonnancePapierSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await papier.annulerOrdonnancePapier(req.user!, req.params['id'] as string, req.body.motif);
  res.json({ success: true, data, message: 'Saisie annulee' });
});

// Valeur critique d'une ordonnance papier : le directeur a appele le patient.
router.post('/demandes/:id/appel-patient', PERSONNEL_LABO, async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await labo.confirmerAppelPatient(req.user!, req.params['id'] as string);
  res.json({ success: true, data, message: 'Appel confirme' });
});

export default router;
