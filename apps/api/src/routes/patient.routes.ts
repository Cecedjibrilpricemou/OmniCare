import { Router, Response } from 'express';
import type { AuthRequest } from '../middlewares/auth.middleware';
import * as hopital from '../services/hopital.service';
import * as labo from '../services/laboratoire.service';
import { ValidationError } from '../utils/app-error';
import type { EpisodePatientView, EvolutionResultatView, ExamenSuiviView } from '@baobaoheath/shared-types';
import {
  getPatientsController,
  getPatientByIdController,
  getPatientByQrCodeController,
  getMyProfileController,
  updateMyProfileController,
  exportDossierController,
  updateStructurePrefereeController,
} from '../controllers/patient.controller';
import { getMesConsultationsController } from '../controllers/consultation.controller';
import * as demandeRdv from '../services/demande-rendez-vous.service';
import * as teleconsultation from '../services/teleconsultation.service';
import * as salle from '../services/salle-teleconsultation.service';
import type { SeanceTeleconsultationView } from '@baobaoheath/shared-types';
import { serveursAppel } from '../services/appels.service';
import type {
  DemandeRendezVousView, PartieDossier, ServeursAppelView, TeleconsultationInfoView,
} from '@baobaoheath/shared-types';
import { choixApresAnnulationSchema, secondeChanceSchema, creerDemandeRendezVousSchema, declarerConstantesSchema, partiesDossierSchema } from '../validators/api.schemas';
import * as annulations from '../services/annulations-teleconsultation.service';
import * as seanceVideo from '../services/seance-video.service';
import { authenticate } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { validateBody } from '../middlewares/validate.middleware';
import {
  definirAdresseSchema,
  definirPinUssdSchema,
  updatePatientSchema,
  updateStructurePrefereeSchema,
} from '../validators/api.schemas';
import * as ussd from '../services/ussd.service';
import * as adresse from '../services/patient-adresse.service';
import * as demandeCorrection from '../services/demande-correction.service';
import * as accesDossier from '../services/acces-dossier.service';
import type { AdressePatientView, DemandeCorrectionIdentiteView } from '@baobaoheath/shared-types';
import { demanderCorrectionIdentiteSchema, payerFactureVisiteSchema } from '../validators/api.schemas';
import * as paiementVisite from '../services/paiement-visite.service';
import { completerIdentite } from '../services/patient.service';
import { completerIdentiteSchema } from '../validators/api.schemas';

const router = Router();

// S2 : plus de creation de patient sans connexion ici. Le patient s'inscrit
// par /auth/register, l'accueil passe par /hopital/patients, l'ASC par la
// synchronisation. L'ancienne route ouvrait en plus une session au nom du
// patient cree.

router.get('/me', authenticate, requireRole('PATIENT'), getMyProfileController);
router.put('/me', authenticate, requireRole('PATIENT'), validateBody(updatePatientSchema), updateMyProfileController);
router.put('/me/structure', authenticate, requireRole('PATIENT'), validateBody(updateStructurePrefereeSchema), updateStructurePrefereeController);
router.get('/me/export', authenticate, requireRole('PATIENT'), exportDossierController);

// M3 : l'adresse qui decide a quelles pharmacies part son ordonnance, et ou
// le motard livre. La position GPS n'y entre qu'avec son accord.
router.get('/me/adresse', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: AdressePatientView = await adresse.monAdresse(req.user!.userId);
  res.json({ success: true, data });
});

router.put('/me/adresse', authenticate, requireRole('PATIENT'), validateBody(definirAdresseSchema), async (req: AuthRequest, res: Response) => {
  const data: AdressePatientView = await adresse.definirAdresse(req.user!.userId, req.body);
  res.json({ success: true, data, message: 'Adresse enregistree' });
});

// R15 : le patient demande la correction de son identite ; l'accueil decide.
// 2026-12-06 : completer une fois sa date de naissance et son sexe (inventes a l'inscription).
router.put('/me/identite', authenticate, requireRole('PATIENT'), validateBody(completerIdentiteSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await completerIdentite(req.user!.userId, req.body) });
});

router.post('/me/demandes-correction', authenticate, requireRole('PATIENT'), validateBody(demanderCorrectionIdentiteSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeCorrectionIdentiteView = await demandeCorrection.demanderCorrection(req.user!.userId, req.body);
  res.status(201).json({ success: true, data, message: "Demande envoyee a l'accueil" });
});

router.get('/me/demandes-correction', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: DemandeCorrectionIdentiteView[] = await demandeCorrection.mesDemandes(req.user!.userId);
  res.json({ success: true, data });
});

// Le code PIN qui ouvre le dossier par USSD. Le mot de passe du compte est
// exige : une session laissee ouverte ne doit pas suffire a le poser.
router.put('/me/pin-ussd', authenticate, requireRole('PATIENT'), validateBody(definirPinUssdSchema), async (req: AuthRequest, res: Response) => {
  await ussd.definirPinUssd(req.user!.userId, req.body);
  res.json({ success: true, message: 'Code PIN enregistre' });
});

// ── Prise de rendez-vous a distance (addendum du 2026-09-28, point 6) ─
// Le patient demande depuis chez lui ; un medecin repond en fixant l'heure.
router.post('/me/demandes-rendez-vous', authenticate, requireRole('PATIENT'), validateBody(creerDemandeRendezVousSchema), async (req: AuthRequest, res: Response) => {
  const data: DemandeRendezVousView = await demandeRdv.creerDemande(req.user!.userId, req.body);
  res.status(201).json({ success: true, data, message: 'Demande envoyee' });
});

router.get('/me/demandes-rendez-vous', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: DemandeRendezVousView[] = await demandeRdv.mesDemandes(req.user!.userId);
  res.json({ success: true, data });
});

router.post('/me/demandes-rendez-vous/:id/annuler', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: DemandeRendezVousView = await demandeRdv.annulerDemande(req.user!.userId, req.params['id'] as string);
  res.json({ success: true, data });
});

// ── Lot T1 (2026-12-11) : la demande de teleconsultation ─────────────
// Ce que l'ecran doit savoir avant de proposer « En ligne » : ouverte ou
// non, le numero d'urgence, et les conditions en vigueur.
router.get('/me/teleconsultation', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: TeleconsultationInfoView = await teleconsultation.infoTeleconsultation(req.user!.userId);
  res.json({ success: true, data });
});

// Le test de l'appareil : les serveurs du relais, ceux des appels du lot M7.
// Le mot de passe du relais expire ; jamais en cache.
router.get('/me/teleconsultation/serveurs', authenticate, requireRole('PATIENT'), async (_req: AuthRequest, res: Response) => {
  await teleconsultation.exigerOuverte();
  const data: ServeursAppelView = serveursAppel();
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ success: true, data });
});

// Le test de l'appareil : 256 Ko au hasard, chronometres par le navigateur.
// Limite en nombre d'appels dans index.ts.
router.get('/me/teleconsultation/test-debit', authenticate, requireRole('PATIENT'), async (_req: AuthRequest, res: Response) => {
  const bloc = await teleconsultation.blocTestDebit();
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.send(bloc);
});
// Lot T3 : la salle d'attente de la seance en ligne. Le clic note l'arrivee ;
// l'accueil confirme la presence.
router.post('/me/teleconsultations/:id/salle', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: SeanceTeleconsultationView = await salle.entrerDansLaSalle(req.user!.userId, req.params['id'] as string);
  res.json({ success: true, data });
});
router.post('/me/teleconsultations/:id/salle/quitter', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: SeanceTeleconsultationView = await salle.quitterLaSalle(req.user!.userId, req.params['id'] as string);
  res.json({ success: true, data });
});
// Lot T4 : la temperature et le poids que le patient declare lui-meme.
router.post('/me/teleconsultations/:id/constantes', authenticate, requireRole('PATIENT'), validateBody(declarerConstantesSchema), async (req: AuthRequest, res: Response) => {
  const data: SeanceTeleconsultationView = await seanceVideo.declarerConstantes(req.user!.userId, req.params['id'] as string, req.body);
  res.json({ success: true, data });
});
// Lot T6 : annuler (jusqu'a l'heure, selon la regle figee de la clinique),
// demander une autre heure (avant le delai ; l'accueil reprogramme), choisir
// apres une annulation par la clinique.
router.post('/me/teleconsultations/:id/annuler', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: SeanceTeleconsultationView = await annulations.annulerParPatient(req.user!.userId, req.params['id'] as string);
  res.json({ success: true, data });
});
router.post('/me/teleconsultations/:id/autre-heure', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: SeanceTeleconsultationView = await annulations.demanderAutreHeure(req.user!.userId, req.params['id'] as string);
  res.json({ success: true, data });
});
router.post('/me/teleconsultations/:id/choix', authenticate, requireRole('PATIENT'), validateBody(choixApresAnnulationSchema), async (req: AuthRequest, res: Response) => {
  const data: SeanceTeleconsultationView = await annulations.choisirApresAnnulation(req.user!.userId, req.params['id'] as string, req.body.choix);
  res.json({ success: true, data });
});
// Seconde chance : absent a une seance payee, le patient donne ses
// disponibilites ; la fenetre de son espace s'ouvre une seule fois.
router.post('/me/teleconsultations/:id/seconde-chance', authenticate, requireRole('PATIENT'), validateBody(secondeChanceSchema), async (req: AuthRequest, res: Response) => {
  const data: SeanceTeleconsultationView = await annulations.demanderSecondeChance(req.user!.userId, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Disponibilites envoyees : la clinique va fixer la nouvelle heure' });
});
router.post('/me/teleconsultations/:id/seconde-chance/vue', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: SeanceTeleconsultationView = await annulations.marquerSecondeChanceVue(req.user!.userId, req.params['id'] as string);
  res.json({ success: true, data });
});
router.get('/me/consultations', authenticate, requireRole('PATIENT'), getMesConsultationsController);

// L'acces des medecins a son historique : les demandes recues, les accords
// donnes, et les gestes pour accepter, refuser ou retirer.
router.get('/me/acces-dossier', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await accesDossier.mesAutorisations(req.user!.userId) });
});
// Le corps est facultatif : sans `parties`, tout est partage, comme avant.
router.post('/me/acces-dossier/:id/accorder', authenticate, requireRole('PATIENT'), validateBody(partiesDossierSchema.partial()), async (req: AuthRequest, res: Response) => {
  const { parties } = req.body as { parties?: PartieDossier[] };
  res.json({ success: true, data: await accesDossier.accorderAcces(req.user!.userId, req.params['id'] as string, parties) });
});
// Changer ce qu'on partage avec ce medecin, sans retirer l'accord (EF-02-05).
router.put('/me/acces-dossier/:id/parties', authenticate, requireRole('PATIENT'), validateBody(partiesDossierSchema), async (req: AuthRequest, res: Response) => {
  const { parties } = req.body as { parties: PartieDossier[] };
  res.json({ success: true, data: await accesDossier.modifierParties(req.user!.userId, req.params['id'] as string, parties) });
});
router.post('/me/acces-dossier/:id/refuser', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await accesDossier.refuserAcces(req.user!.userId, req.params['id'] as string) });
});
router.post('/me/acces-dossier/:id/retirer', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await accesDossier.retirerAcces(req.user!.userId, req.params['id'] as string) });
});

// P1 — parcours hospitalier du patient : episodes, demandes d'analyse, orientations.
router.get('/me/episodes', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: EpisodePatientView[] = await hopital.mesEpisodes(req.user!.userId);
  res.json({ success: true, data });
});
router.get('/me/demandes-analyse/:id/document', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const html = await hopital.documentDemandePourPatient(req.user!.userId, req.params['id'] as string);
  res.type('html').send(html);
});

// P2 — resultats diffuses au patient (EF-04-09) et courbes d'evolution (EF-04-10).
router.get('/me/demandes-analyse/:id/compte-rendu', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const html = await labo.compteRenduPatient(req.user!.userId, req.params['id'] as string);
  res.type('html').send(html);
});
router.get('/me/resultats/examens-suivis', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data: ExamenSuiviView[] = await labo.examensSuivisPourPatient(req.user!.userId);
  res.json({ success: true, data });
});
router.get('/me/resultats/evolution', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const codeLoinc = req.query['codeLoinc'];
  if (typeof codeLoinc !== 'string' || !codeLoinc.trim()) throw new ValidationError('codeLoinc requis');
  const data: EvolutionResultatView = await labo.evolutionPourPatient(req.user!.userId, codeLoinc.trim());
  res.json({ success: true, data });
});

// ── Lot 3b de l'argent des cliniques (2026-12-03) : payer sa visite en ligne ──
// **Avant `GET /:id`, toujours.** Declaree apres, `GET /factures-visite`
// etait prise pour la fiche d'un patient nomme « factures-visite » : la garde
// des soignants refusait le patient, et sa liste restait vide.
router.get('/factures-visite', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data = await paiementVisite.mesFacturesVisite(req.user!.userId);
  res.json({ success: true, data });
});

router.post('/factures-visite/:id/payer', authenticate, requireRole('PATIENT'), validateBody(payerFactureVisiteSchema), async (req: AuthRequest, res: Response) => {
  const data = await paiementVisite.payerFactureVisite(req.user!.userId, String(req.params['id']), req.body);
  res.status(201).json({ success: true, data });
});

router.post('/paiements-visite/:id/verifier', authenticate, requireRole('PATIENT'), async (req: AuthRequest, res: Response) => {
  const data = await paiementVisite.verifierPaiementVisite(req.user!.userId, String(req.params['id']));
  res.json({ success: true, data });
});

// La fiche medicale (allergies, maladies chroniques) est au soin. L'accueil
// et l'administration retrouvent un patient par /hopital/patients/recherche.
router.get('/', authenticate, requireRole('ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME'), getPatientsController);
router.get('/qr/:qrCode', authenticate, requireRole('ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME'), getPatientByQrCodeController);
router.get('/:id', authenticate, requireRole('ASC', 'ASC_SUPERVISOR', 'MEDECIN', 'SAGE_FEMME'), getPatientByIdController);

export default router;
