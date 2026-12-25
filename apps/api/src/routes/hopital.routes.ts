// src/routes/hopital.routes.ts
// P1 — Hopital (EF-03) : admission, episodes de soins, orientation, demandes
// d'analyse, tableau de bord. Reserve au personnel d'une structure.
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { exigerPermission } from '../services/metiers.service';
import { sansValeursDAnalysePour } from '../middlewares/secret-medical.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import * as hopital from '../services/hopital.service';
import * as demandeRdv from '../services/demande-rendez-vous.service';
import * as teleAccueil from '../services/teleconsultation-accueil.service';
import * as plateau from '../services/plateau-technique.service';
import * as infirmier from '../services/infirmier.service';
import * as facture from '../services/facture-visite.service';
import {
  annulerDemandeSchema,
  choixLaboratoiresQuerySchema,
  createDemandeAnalyseSchema,
  createDemandesRepartiesSchema,
  ouvrirConsultationSchema,
  createEpisodeSchema,
  episodesQuerySchema,
  orientationSchema,
  changerMedecinSchema,
  annulerOrientationSchema,
  orienterDemandeRendezVousSchema,
  accepterTeleconsultationSchema,
  refuserDemandeRendezVousSchema,
  updateEpisodeSchema,
  creerPatientComptoirSchema,
  ajouterActeFactureSchema,
  annulerLigneFactureSchema,
  reprogrammerSeanceSchema,
  annulerSeanceCliniqueSchema,
} from '../validators/api.schemas';
import * as annulations from '../services/annulations-teleconsultation.service';
import type {
  ChoixLaboratoiresView,
  DemandeRendezVousView,
  PresenceDuJourView,
  SeanceAccueilView,
  DemandeAnalyseView,
  EpisodeSoinsView,
  ExamenView,
  PatientRechercheView,
  StructureRefView,
  TableauDeBordHopitalView,
  ServiceHospitalierView,
} from '@baobaoheath/shared-types';
import type { SoinInfirmierView } from '@baobaoheath/shared-types';

const router = Router();

router.use(authenticate);
router.use(requireRole('AGENT_ACCUEIL', 'MEDECIN', 'SAGE_FEMME', 'ADMIN_STRUCTURE'));
// L'accueil et l'administration suivent le parcours sans en lire le contenu :
// aucune reponse de ce routeur ne leur porte une valeur d'analyse.
router.use(sansValeursDAnalysePour('AGENT_ACCUEIL', 'ADMIN_STRUCTURE'));

/**
 * Addendum du 2026-09-28 : l'accueil ne fait plus rien de medical. Il cherche
 * ou cree le patient, ouvre l'episode de la visite, pointe la presence et
 * redirige. Prescrire une analyse, la lire, l'annuler : c'est le medecin.
 *
 * Le routeur laisse passer l'accueil pour tout le reste, donc chaque route
 * medicale porte sa propre garde.
 */
//
// L'administrateur de la structure non plus : il dirige l'etablissement, il
// ne soigne pas. Prescrire, ouvrir une consultation, clore la prise en charge
// sont des actes du medecin.
const ACTE_MEDICAL = requireRole('MEDECIN', 'SAGE_FEMME');

// Les metiers de l'etablissement (2026-12-04) : un metier monte sur l'accueil
// peut n'avoir ni l'admission, ni les rendez-vous, ni la facture.
const ADMISSION = exigerPermission('ACCUEIL_ADMISSION');
const RENDEZ_VOUS = exigerPermission('ACCUEIL_RENDEZ_VOUS');

// Les erreurs metier (AppError) remontent au middleware global : pas de
// try/catch ici, Express 5 propage les rejets des handlers async.

// ── Demandes de rendez-vous à distance sans médecin désigné ──────────
// L'accueil les oriente : c'est son métier, et le seul qu'il garde sur ce
// circuit. Il ne fixe pas l'heure.
router.get('/demandes', RENDEZ_VOUS, async (req: AuthRequest, res: Response) => {
  const data: DemandeRendezVousView[] = await demandeRdv.demandesAOrienter(req.user!);
  res.json({ success: true, data });
});

router.post('/demandes/:id/orienter', RENDEZ_VOUS, validateBody(orienterDemandeRendezVousSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeRendezVousView = await demandeRdv.orienterDemande(req.user!, req.params['id'] as string, req.body.idMedecin);
  res.json({ success: true, data, message: 'Demande orientée : le médecin est prévenu' });
});

// ── Lot T2 : l'onglet « Teleconsultations » ──────────────────────────
// L'accueil ou le responsable accepte en choisissant le medecin et l'heure,
// ou refuse avec un motif. Jamais le medecin seul.
const TELECONSULTATIONS = [requireRole('AGENT_ACCUEIL', 'ADMIN_STRUCTURE'), RENDEZ_VOUS];

router.get('/teleconsultations/demandes', ...TELECONSULTATIONS, async (req: AuthRequest, res: Response) => {
  const data: DemandeRendezVousView[] = await teleAccueil.demandesEnLigne(req.user!);
  res.json({ success: true, data });
});

router.post('/teleconsultations/demandes/:id/accepter', ...TELECONSULTATIONS, validateBody(accepterTeleconsultationSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeRendezVousView = await teleAccueil.accepterEnLigne(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Séance fixée : le patient et le médecin sont prévenus' });
});

router.post('/teleconsultations/demandes/:id/refuser', ...TELECONSULTATIONS, validateBody(refuserDemandeRendezVousSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeRendezVousView = await teleAccueil.refuserEnLigne(req.user!, req.params['id'] as string, req.body.motif);
  res.json({ success: true, data, message: 'Demande refusée : le patient est prévenu' });
});

router.get('/teleconsultations/seances', ...TELECONSULTATIONS, async (req: AuthRequest, res: Response) => {
  const data: SeanceAccueilView[] = await teleAccueil.seancesAVenir(req.user!);
  res.json({ success: true, data });
});

// Lot T3 : la presence est notee au clic du patient ; l'accueil la confirme
// ou la corrige (« pas arrive »).
router.post('/teleconsultations/seances/:id/confirmer', ...TELECONSULTATIONS, async (req: AuthRequest, res: Response) => {
  const data: SeanceAccueilView = await teleAccueil.confirmerPresence(req.user!, req.params['id'] as string);
  res.json({ success: true, data, message: 'Présence confirmée' });
});

router.post('/teleconsultations/seances/:id/corriger', ...TELECONSULTATIONS, async (req: AuthRequest, res: Response) => {
  const data: SeanceAccueilView = await teleAccueil.corrigerPresence(req.user!, req.params['id'] as string);
  res.json({ success: true, data, message: 'Présence corrigée : le patient est prévenu' });
});

// Lot T4 : une seance interrompue, reprogrammee sans nouvelle facture.
router.post('/teleconsultations/seances/:id/reprogrammer', ...TELECONSULTATIONS, validateBody(reprogrammerSeanceSchema), async (req: AuthRequest, res: Response) => {
  const data: SeanceAccueilView = await teleAccueil.reprogrammerSeance(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Séance reprogrammée, sans nouvelle facture : le patient est prévenu' });
});

// Lot T6 : la clinique annule, avec un motif de la liste. Si le patient avait
// paye, il choisit : remboursement entier ou nouvelle heure sans payer.
router.post('/teleconsultations/seances/:id/annuler', ...TELECONSULTATIONS, validateBody(annulerSeanceCliniqueSchema), async (req: AuthRequest, res: Response) => {
  await annulations.annulerParClinique(req.user!, req.params['id'] as string, req.body.motif);
  const data: SeanceAccueilView[] = await teleAccueil.seancesAVenir(req.user!);
  res.json({ success: true, data, message: 'Séance annulée : le patient et le médecin sont prévenus' });
});

// ── Pointage de présence (addendum du 2026-09-28, point 2) ───────────
// Le seul geste de l'accueil sur un rendez-vous : il ne le crée pas et n'en
// change pas l'heure.
/**
 * Creer le dossier d'un patient au comptoir (EF-03-01).
 *
 * **L'accueil reste chez lui.** Il etait renvoye vers la page publique
 * d'inscription, dans un nouvel onglet, et perdait l'admission en cours.
 *
 * Le mot de passe temporaire est rendu **une seule fois**, pour etre remis au
 * patient : il n'est stocke nulle part en clair, et le patient doit le changer
 * a sa premiere connexion.
 */
router.post('/patients', ADMISSION, validateBody(creerPatientComptoirSchema), async (req: AuthRequest, res: Response) => {
  const data = await hopital.creerPatientAuComptoir(req.user!, req.body);
  res.status(201).json({
    success: true,
    data,
    message: `Dossier de ${data.patient.prenom} ${data.patient.nom} cree. `
      + (data.emailEnvoye
        ? `Ses acces lui ont ete envoyes par e-mail : il devra changer son mot de passe a sa premiere connexion.`
        : `Remettez-lui son mot de passe : il devra le changer a sa premiere connexion.`),
  });
});

router.get('/presences', RENDEZ_VOUS, async (req: AuthRequest, res: Response) => {
  const data: PresenceDuJourView[] = await hopital.presencesDuJour(
    req.user!,
    typeof req.query['jour'] === 'string' ? req.query['jour'] : undefined
  );
  res.json({ success: true, data });
});

router.post('/rendez-vous/:id/presence', RENDEZ_VOUS, async (req: AuthRequest, res: Response) => {
  const data: PresenceDuJourView = await hopital.pointerPresence(req.user!, req.params['id'] as string);
  res.json({ success: true, data, message: 'Arrivée pointée : le médecin est prévenu' });
});

// ── Tableau de bord (EF-03-07) ───────────────────────────────────────
router.get('/tableau-de-bord', async (req: AuthRequest, res: Response) => {
  const data: TableauDeBordHopitalView = await hopital.tableauDeBord(req.user!);
  res.json({ success: true, data });
});

// ── Recherche patient avant admission (EF-03-01) ─────────────────────
router.get('/patients/recherche', async (req: AuthRequest, res: Response) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
  const data: PatientRechercheView[] = await hopital.rechercherPatients(req.user!, q);
  res.json({ success: true, data });
});

// ── Referentiels ─────────────────────────────────────────────────────
router.get('/examens', async (req: AuthRequest, res: Response) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
  const categorie = typeof req.query['categorie'] === 'string' ? req.query['categorie'] : undefined;
  const data: ExamenView[] = await hopital.listerExamens(q, categorie);
  res.json({ success: true, data });
});

/**
 * Les laboratoires proposes, groupes et couverture chiffree.
 *
 * **Remplace la liste plate**, qui rendait tous les laboratoires actifs du
 * pays sans dire lesquels savaient faire les examens coches : le laboratoire
 * recevait la demande et decouvrait qu'il ne la realisait pas. Le patient,
 * lui, s'etait deplace.
 */
router.get('/laboratoires', validateQuery(choixLaboratoiresQuerySchema), async (req: AuthRequest, res: Response) => {
  const q = req.query as { examens?: string | string[]; toutLePays?: boolean };
  const examens = q.examens === undefined ? [] : Array.isArray(q.examens) ? q.examens : [q.examens];
  const data: ChoixLaboratoiresView = await plateau.laboratoiresPour(
    req.user!, examens, q.toutLePays === true,
  );
  res.json({ success: true, data });
});

router.get('/medecins', async (req: AuthRequest, res: Response) => {
  const data = await hopital.listerMedecinsDeLaStructure(req.user!);
  res.json({ success: true, data });
});

// Les services ouverts : l'accueil oriente vers un service, puis l'un de ses medecins.
router.get('/services', async (req: AuthRequest, res: Response) => {
  const data: ServiceHospitalierView[] = await hopital.listerServicesDeLaStructure(req.user!);
  res.json({ success: true, data });
});

// ── Episodes de soins (EF-03-02, EF-03-05) ───────────────────────────
router.get('/episodes', validateQuery(episodesQuerySchema), async (req: AuthRequest, res: Response) => {
  const { statut, q, page, limit } = req.query as { statut?: string; q?: string; page?: number; limit?: number };
  const data = await hopital.listerEpisodes(req.user!, { statut, q, page: page ?? 1, limit: limit ?? 20 });
  res.json({ success: true, data });
});

router.post('/episodes', ADMISSION, validateBody(createEpisodeSchema), async (req: AuthRequest, res: Response) => {
  const data: EpisodeSoinsView = await hopital.creerEpisode(req.user!, req.body);
  res.status(201).json({ success: true, data });
});

/**
 * Les soins infirmiers de la visite, pour le praticien qui la suit. Un acte
 * de soin : ni l'accueil ni l'administration ne les lisent.
 */
router.get('/episodes/:id/soins', ACTE_MEDICAL, async (req: AuthRequest, res: Response) => {
  const data: SoinInfirmierView[] = await infirmier.soinsDeLaVisite(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

router.get('/episodes/:id', async (req: AuthRequest, res: Response) => {
  const data: EpisodeSoinsView = await hopital.getEpisode(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

router.patch('/episodes/:id', ADMISSION, validateBody(updateEpisodeSchema), async (req: AuthRequest, res: Response) => {
  const data: EpisodeSoinsView = await hopital.modifierEpisode(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data });
});

router.post('/episodes/:id/cloturer', ACTE_MEDICAL, async (req: AuthRequest, res: Response) => {
  const data: EpisodeSoinsView = await hopital.cloturerEpisode(req.user!, req.params['id'] as string, false);
  res.json({ success: true, data });
});

// ── Lot 2 de l'argent des cliniques : la facture de la visite ─────────
// Accueil et administrateur seulement : le medecin ne voit aucun montant.
const FACTURATION = [requireRole('AGENT_ACCUEIL', 'ADMIN_STRUCTURE'), exigerPermission('ACCUEIL_FACTURE')];

router.get('/actes-facturables', FACTURATION, async (req: AuthRequest, res: Response) => {
  const data = await facture.actesFacturables(req.user!);
  res.json({ success: true, data });
});

router.get('/episodes/:id/facture', FACTURATION, async (req: AuthRequest, res: Response) => {
  const data = await facture.lireFacture(req.user!, String(req.params['id']));
  res.json({ success: true, data });
});

router.post('/episodes/:id/facture/lignes', FACTURATION, validateBody(ajouterActeFactureSchema), async (req: AuthRequest, res: Response) => {
  const data = await facture.ajouterActe(req.user!, String(req.params['id']), req.body);
  res.status(201).json({ success: true, data });
});

router.post('/factures-visite/lignes/:id/annuler', FACTURATION, validateBody(annulerLigneFactureSchema), async (req: AuthRequest, res: Response) => {
  const data = await facture.annulerLigne(req.user!, String(req.params['id']), req.body.motif);
  res.json({ success: true, data });
});

router.post('/episodes/:id/annuler', ADMISSION, async (req: AuthRequest, res: Response) => {
  const data: EpisodeSoinsView = await hopital.cloturerEpisode(req.user!, req.params['id'] as string, true);
  res.json({ success: true, data });
});

router.post('/episodes/:id/orientation', ADMISSION, validateBody(orientationSchema), async (req: AuthRequest, res: Response) => {
  const data: EpisodeSoinsView = await hopital.orienter(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data });
});

/**
 * Lot O2 (2026-12-05) : changer de medecin ou annuler l orientation. Ouvert a
 * l accueil, a l administration et aux praticiens : le service dit qui peut
 * (qui a oriente, le responsable de la structure, le medecin lui-meme).
 * La garde de l admission ne retient que l accueil : un praticien la passe.
 */
router.post('/episodes/:id/orientation/changer', ADMISSION, validateBody(changerMedecinSchema), async (req: AuthRequest, res: Response) => {
  const data: EpisodeSoinsView = await hopital.changerMedecin(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Medecin change : l ancien, le nouveau et le patient sont prevenus' });
});

router.post('/episodes/:id/orientation/annuler', ADMISSION, validateBody(annulerOrientationSchema), async (req: AuthRequest, res: Response) => {
  const data: EpisodeSoinsView = await hopital.annulerOrientation(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Orientation annulee : le medecin et le patient sont prevenus' });
});

// ── Demandes d'analyse (EF-03-03, EF-03-04, EF-03-06) ────────────────
/**
 * Ouvrir la consultation de cette visite.
 *
 * Reserve a l'acte medical : l'accueil oriente et pointe, il ne consulte pas
 * (addendum du 2026-09-28, point 9).
 */
router.post('/episodes/:id/consultation', ACTE_MEDICAL, validateBody(ouvrirConsultationSchema), async (req: AuthRequest, res: Response) => {
  const data = await hopital.ouvrirConsultationDeLEpisode(req.user!, String(req.params.id), req.body);
  res.status(201).json({ success: true, data });
});

router.post('/episodes/:id/demandes-analyse', ACTE_MEDICAL, validateBody(createDemandeAnalyseSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await hopital.creerDemandeAnalyse(req.user!, req.params['id'] as string, req.body);
  res.status(201).json({ success: true, data });
});

// Une prescription repartie entre plusieurs laboratoires de la plateforme.
router.post('/episodes/:id/demandes-analyse/reparties', ACTE_MEDICAL, validateBody(createDemandesRepartiesSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView[] = await hopital.creerDemandesReparties(req.user!, req.params['id'] as string, req.body);
  res.status(201).json({ success: true, data });
});

router.get('/demandes-analyse/:id', ACTE_MEDICAL, async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await hopital.getDemandeAnalyse(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

router.post('/demandes-analyse/:id/annuler', ACTE_MEDICAL, validateBody(annulerDemandeSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeAnalyseView = await hopital.annulerDemandeAnalyse(req.user!, req.params['id'] as string, req.body.motif);
  res.json({ success: true, data });
});

// Bon d'examen imprimable (HTML pret pour window.print).
router.get('/demandes-analyse/:id/document', ACTE_MEDICAL, async (req: AuthRequest, res: Response) => {
  const html = await hopital.documentDemandeAnalyse(req.user!, req.params['id'] as string);
  res.type('html').send(html);
});

export default router;
