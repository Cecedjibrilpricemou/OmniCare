import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/rbac.middleware';
import { corpsJsonMultipart, recevoirPiecesAgrement, typeMimeReel } from '../middlewares/upload.middleware';
import * as piecesAgrement from '../services/piece-agrement.service';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import { uploadLogo, uploadVisuel } from '../middlewares/upload.middleware';
import * as visuels from '../services/visuels.service';
import * as servicesHospitaliers from '../services/services-hospitaliers.service';
import * as demandes from '../services/demande-agrement.service';
import { uploadLogoController } from '../controllers/upload.controller';
import { ValidationError } from '../utils/app-error';
import * as plateau from '../services/plateau-technique.service';
import type { PeriodeFinances, PharmacieRattacheeView, StructureConseilleeView, StructureRefView } from '@baobaoheath/shared-types';
import * as service from '../services/admin-structure.service';
import * as demandesNom from '../services/demande-nom.service';
import * as carte from '../services/structures-carte.service';
import * as tarifs from '../services/tarifs-clinique.service';
import * as reglesTele from '../services/regles-teleconsultation.service';
import * as finances from '../services/finances-clinique.service';
import * as tableauDeBord from '../services/tableau-de-bord-clinique.service';
import * as chambres from '../services/chambres.service';
import * as metiers from '../services/metiers.service';
import { gardeGestion } from '../services/metiers.service';
import * as suppression from '../services/suppression.service';
import * as parametresService from '../services/parametres.service';
import * as securiteConnexion from '../services/securite-connexion.service';
import * as textesSite from '../services/textes-site.service';
import { journalConnexionsEtablissement } from '../services/journal-connexions.service';
import type {
  AgentStructureView,
  CreationAgentView,
  CreationPharmacieView,
  CreationStructureView,
  DemandePharmacieView,
  DepotDemandeView,
  ParametresSystemeView,
  ReglesTeleconsultationView,
  ParametresVisuelsView,
  ReinitialisationMotDePasseView,
  ServiceHospitalierView,
  StructureAdminView,
  DetailsCliniqueView, MaStructureView, ServicesCliniqueView, StatsStructureView, TableauDeBordCliniqueView,
  StructurePubliqueView,
  SuppressionStructureView,
} from '@baobaoheath/shared-types';
import {
  conseillerStructureSchema,
  supprimerSchema,
  createAgentStructureSchema,
  definirBureauSchema,
  createPharmacieSchema,
  demandePharmacieHospitaliereSchema,
  createStructureSchema,
  updateParametresSystemeSchema,
  modifierSecuriteConnexionSchema,
  modifierSecuriteConnexionStructureSchema,
  reinitialiserCodeApplicationSchema,
  publierTexteSiteSchema,
  updateStructureSchema,
  renommerStructureSchema,
  definirPartenariatSchema,
  decrireVisuelSchema,
  modifierProfilAgentSchema,
  equipeAgentSchema,
  creerServiceSchema,
  modifierServiceSchema,
  definirPositionSchema,
  definirHorairesSchema,
  creerActeTarifeSchema,
  modifierActeTarifeSchema,
  reglesCaisseSchema,
  reglesTeleconsultationSchema,
  financesQuerySchema,
  creerCategorieChambreSchema,
  modifierCategorieChambreSchema,
  creerChambreSchema,
  modifierChambreSchema,
  modifierLitSchema,
  creerMetierSchema,
  modifierMetierSchema,
  activitePharmacieQuerySchema,
} from '../validators/api.schemas';
import * as equipesOfficine from '../services/equipes-officine.service';
import { activitePharmacieClinique, pharmaciesSuivies } from '../services/activite-pharmacies.service';

const router = Router();

router.get('/structures/publiques', async (_req: Request, res: Response) => {
  // Annotation = contrat : un champ retire du select casse ici, au lieu
  // de devenir undefined dans une liste deroulante.
  const data: StructurePubliqueView[] = await service.getStructuresPubliques();
  res.json({ success: true, data });
});

router.use(authenticate);

// Lot B des parametres (2026-12-15) : les connexions du personnel de
// l'etablissement, comme le titulaire d'une officine lit celles de la sienne.
router.get('/connexions', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const page = Number(req.query['page'] ?? 1);
  const limit = Number(req.query['limit'] ?? 25);
  const data = await journalConnexionsEtablissement(
    req.user!.userId,
    Number.isFinite(page) ? page : 1,
    Number.isFinite(limit) ? limit : 25,
  );
  res.json({ success: true, data });
});

router.get('/agents', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: AgentStructureView[] = await service.getAgentsStructure(req.user!.userId);
  res.json({ success: true, data });
});

router.get('/pharmacies', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: StructureAdminView[] = await service.getPharmaciesStructure(req.user!.userId);
  res.json({ success: true, data });
});

/**
 * Les pharmacies que l'hopital a demande d'ouvrir, et ou en est chacune.
 *
 * L'administrateur d'un hopital ne cree plus sa pharmacie : il la demande, et
 * l'administration de la plateforme la valide, la met en analyse ou la refuse,
 * avec un motif qu'il lit ici et recoit par courriel.
 */
router.get('/pharmacies/demandes', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: DemandePharmacieView[] = await demandes.listerDemandesPharmacie(req.user!);
  res.json({ success: true, data });
});

router.post('/pharmacies/demandes', requireRole('ADMIN_STRUCTURE'), validateBody(demandePharmacieHospitaliereSchema), async (req: AuthRequest, res: Response) => {
  const data: DepotDemandeView = await demandes.deposerPharmacieHospitaliere(req.user!, req.body);
  res.status(201).json({ success: true, data });
});

// Les heures des equipes de jour et de nuit d'une pharmacie de la clinique
// (2026-12-05), en lecture : depuis le 2026-12-13, c'est son titulaire qui
// les fixe.
router.get('/pharmacies/:id/equipes', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await equipesOfficine.lireEquipesPharmacieClinique(req.user!, req.params['id'] as string) });
});

// L'activite d'une pharmacie de la clinique (2026-12-05) : des totaux en
// lecture seule, jamais le detail d'une vente. L'administrateur, et depuis
// le 2026-12-13 le metier qui a la delegation Finances.
router.get('/finances/pharmacies', gardeGestion('GESTION_FINANCES'), async (req: AuthRequest, res: Response) => {
  const data: PharmacieRattacheeView[] = await pharmaciesSuivies(req.user!);
  res.json({ success: true, data });
});

router.get('/pharmacies/:id/activite', gardeGestion('GESTION_FINANCES'), validateQuery(activitePharmacieQuerySchema), async (req: AuthRequest, res: Response) => {
  const { periode } = req.query as { periode: PeriodeFinances };
  res.json({ success: true, data: await activitePharmacieClinique(req.user!, req.params['id'] as string, periode) });
});

/**
 * Le carnet d'adresses de l'etablissement : les laboratoires et cliniques
 * qu'il conseille a ses medecins.
 *
 * **Ce n'est pas un contrat.** Celui qui est conseille n'a rien a accepter :
 * la plateforme autorise deja d'adresser une demande a n'importe quel
 * laboratoire. La declaration ne donne aucun droit, elle met en tete de liste.
 */
router.get('/conseillees', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: StructureConseilleeView[] = await plateau.conseillees(req.user!);
  res.json({ success: true, data });
});

/** Ou l'admin choisit : soi-meme et les deja-conseillees en sont retires. */
router.get('/conseillees/candidats', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: StructureRefView[] = await plateau.laboratoiresCandidats(req.user!);
  res.json({ success: true, data });
});

router.post('/conseillees', requireRole('ADMIN_STRUCTURE'), validateBody(conseillerStructureSchema), async (req: AuthRequest, res: Response) => {
  const data: StructureConseilleeView = await plateau.conseiller(req.user!, req.body.idStructureConseillee);
  res.status(201).json({ success: true, data });
});

router.delete('/conseillees/:id', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  await plateau.retirerConseil(req.user!, req.params['id'] as string);
  res.json({ success: true });
});

router.post('/agents', requireRole('ADMIN_STRUCTURE'), validateBody(createAgentStructureSchema), async (req: AuthRequest, res: Response) => {
  const data: CreationAgentView = await service.creerAgent(req.user!.userId, req.body);
  res.status(201).json({ success: true, data });
});

/**
 * Definir — ou effacer — le bureau d'un medecin.
 *
 * **Un bureau change** : un medecin demenage, un service est redecoupe. Figer
 * la valeur a la creation du compte l'aurait rendue fausse en quelques mois,
 * et un bureau faux est pire que pas de bureau : le patient y va.
 *
 * `null` efface, pour l'hopital qui ne numerote pas ses bureaux et ou l'agent
 * accompagne le patient a pied.
 */
router.put('/agents/:id/bureau', requireRole('ADMIN_STRUCTURE'), validateBody(definirBureauSchema), async (req: AuthRequest, res: Response) => {
  const data = await service.definirBureau(
    req.user!,
    req.params['id'] as string,
    (req.body as { bureau: string | null }).bureau,
  );
  res.json({
    success: true,
    data,
    message: data.bureau
      ? `Bureau de ${data.nomComplet} : ${data.bureau}.`
      : `Bureau de ${data.nomComplet} effacé. L'accueil accompagnera le patient.`,
  });
});

router.put('/agents/:id/desactiver', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  await service.desactiverAgent(req.user!.userId, String(req.params.id));
  res.json({ success: true, message: 'Agent desactive' });
});

// ── Les services de l'etablissement ──────────────────────────────────
router.get('/services', gardeGestion('GESTION_CHAMBRES'), async (req: AuthRequest, res: Response) => {
  const data: ServiceHospitalierView[] = await servicesHospitaliers.listerServices(req.user!.userId);
  res.json({ success: true, data });
});

router.post('/services', requireRole('ADMIN_STRUCTURE'), validateBody(creerServiceSchema), async (req: AuthRequest, res: Response) => {
  const data: ServiceHospitalierView = await servicesHospitaliers.creerService(req.user!.userId, req.body.nom);
  res.status(201).json({ success: true, data });
});

// Renommer, fermer ou rouvrir. Un service ne se supprime pas.
router.put('/services/:id', requireRole('ADMIN_STRUCTURE'), validateBody(modifierServiceSchema), async (req: AuthRequest, res: Response) => {
  const data: ServiceHospitalierView = await servicesHospitaliers.modifierService(req.user!.userId, String(req.params.id), req.body);
  res.json({ success: true, data });
});

router.put('/agents/:id/reactiver', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data = await service.reactiverAgent(req.user!.userId, String(req.params.id));
  res.json({ success: true, data, message: `Compte de ${data.nomComplet} réactivé.` });
});

// Le metier d'un medecin : specialite, numero d'ordre.
router.put('/agents/:id/profil', requireRole('ADMIN_STRUCTURE'), validateBody(modifierProfilAgentSchema), async (req: AuthRequest, res: Response) => {
  const data = await service.modifierProfilAgent(req.user!.userId, String(req.params.id), req.body);
  res.json({ success: true, data, message: `Profil de ${data.nomComplet} enregistré.` });
});

// L'equipe d'un agent : jour, nuit, ou les deux (2026-12-15).
router.put('/agents/:id/equipe', requireRole('ADMIN_STRUCTURE'), validateBody(equipeAgentSchema), async (req: AuthRequest, res: Response) => {
  const data = await service.definirEquipeAgent(req.user!.userId, String(req.params.id), (req.body as { equipe: 'JOUR' | 'NUIT' | null }).equipe);
  res.json({ success: true, data, message: `Équipe de ${data.nomComplet} enregistrée.` });
});

// Un mot de passe temporaire, rendu une fois ; ses sessions sont fermees.
router.post('/agents/:id/mot-de-passe', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: ReinitialisationMotDePasseView = await service.reinitialiserMotDePasseAgent(req.user!.userId, String(req.params.id));
  res.json({ success: true, data });
});

// 2026-12-28 : telephone perdu d'un agent ; ses sessions sont fermees, le
// motif reste au journal. Le super admin le peut aussi, depuis Comptes.
router.post('/agents/:id/code-application/reinitialiser', requireRole('ADMIN_STRUCTURE'), validateBody(reinitialiserCodeApplicationSchema), async (req: AuthRequest, res: Response) => {
  await service.reinitialiserCodeApplicationAgent(req.user!.userId, String(req.params.id), req.body.motif as string);
  res.json({ success: true, message: 'Application d’authentification réinitialisée' });
});

// 2026-12-28 : le code d'application du personnel, regle par l'administrateur
// de la structure ; seulement quand le super admin l'a active.
router.get('/ma-securite-connexion', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await securiteConnexion.etatSecuriteStructure(req.user!.userId) });
});

router.put('/ma-securite-connexion', requireRole('ADMIN_STRUCTURE'), validateBody(modifierSecuriteConnexionStructureSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await securiteConnexion.modifierSecuriteStructure(req.user!.userId, req.body) });
});

/** Ce que le menu doit savoir de la structure : son type, sans statistiques. */
router.get('/ma-structure', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: MaStructureView = await service.maStructure(req.user!.userId);
  res.json({ success: true, data });
});

// EF-11-01 : l'administrateur pose sa clinique ou son laboratoire sur la carte.
router.get('/ma-position', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data = await carte.positionDeMaStructure(req.user!.userId);
  res.json({ success: true, data });
});

router.put('/ma-position', requireRole('ADMIN_STRUCTURE'), validateBody(definirPositionSchema), async (req: AuthRequest, res: Response) => {
  const data = await carte.definirPositionDeMaStructure(req.user!.userId, req.body);
  res.json({ success: true, data, message: 'Position enregistree' });
});

// L argent des cliniques, lot 1 (2026-12-02) : l administrateur fixe ses prix
// et ses regles de caisse. Personne d autre ne touche a un prix.
router.get('/tarifs', gardeGestion('GESTION_TARIFS'), async (req: AuthRequest, res: Response) => {
  const data = await tarifs.listerActes(req.user!.userId);
  res.json({ success: true, data });
});

router.post('/tarifs', gardeGestion('GESTION_TARIFS'), validateBody(creerActeTarifeSchema), async (req: AuthRequest, res: Response) => {
  const data = await tarifs.creerActe(req.user!.userId, req.body);
  res.status(201).json({ success: true, data });
});

router.patch('/tarifs/:id', gardeGestion('GESTION_TARIFS'), validateBody(modifierActeTarifeSchema), async (req: AuthRequest, res: Response) => {
  const data = await tarifs.modifierActe(req.user!.userId, String(req.params['id']), req.body);
  res.json({ success: true, data });
});

router.get('/regles-caisse', gardeGestion('GESTION_TARIFS'), async (req: AuthRequest, res: Response) => {
  const data = await tarifs.lireReglesCaisse(req.user!.userId);
  res.json({ success: true, data });
});

router.put('/regles-caisse', gardeGestion('GESTION_TARIFS'), validateBody(reglesCaisseSchema), async (req: AuthRequest, res: Response) => {
  const data = await tarifs.definirReglesCaisse(req.user!.userId, req.body);
  res.json({ success: true, data, message: 'Regles enregistrees' });
});

// Lot T2 : la consultation en ligne de la clinique. Le responsable seul, sans
// delegation ; chaque changement va au journal d'audit.
router.get('/teleconsultation', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: ReglesTeleconsultationView = await reglesTele.lireReglesTeleconsultation(req.user!.userId);
  res.json({ success: true, data });
});

router.put('/teleconsultation', requireRole('ADMIN_STRUCTURE'), validateBody(reglesTeleconsultationSchema), async (req: AuthRequest, res: Response) => {
  const data: ReglesTeleconsultationView = await reglesTele.definirReglesTeleconsultation(req.user!.userId, req.body);
  res.json({ success: true, data, message: 'Réglages de la consultation en ligne enregistrés' });
});

// Lot 4 (2026-12-04) : l argent de l etablissement, sur une periode. Lui seul le voit.
router.get('/finances', gardeGestion('GESTION_FINANCES'), validateQuery(financesQuerySchema), async (req: AuthRequest, res: Response) => {
  const { periode, date } = req.query as unknown as { periode: 'JOUR' | 'SEMAINE' | 'MOIS' | 'SEMESTRE' | 'ANNEE'; date?: string };
  const data = await finances.financesEtablissement(req.user!.userId, periode, date);
  res.json({ success: true, data });
});

// Le tableau de bord du directeur, lot 1 (2026-12-14) : l activite de
// l etablissement sur une periode, en nombres. Lui seul le voit.
router.get('/tableau-de-bord', requireRole('ADMIN_STRUCTURE'), validateQuery(financesQuerySchema), async (req: AuthRequest, res: Response) => {
  const { periode, date } = req.query as unknown as { periode: 'JOUR' | 'SEMAINE' | 'MOIS' | 'SEMESTRE' | 'ANNEE'; date?: string };
  const data: TableauDeBordCliniqueView = await tableauDeBord.tableauDeBord(req.user!.userId, periode, date);
  res.json({ success: true, data });
});

// Lot 2 (2026-12-14) : les lits, le laboratoire, le stock, les rendez-vous,
// la consultation en ligne, et les alertes du jour.
router.get('/tableau-de-bord/services', requireRole('ADMIN_STRUCTURE'), validateQuery(financesQuerySchema), async (req: AuthRequest, res: Response) => {
  const { periode, date } = req.query as unknown as { periode: 'JOUR' | 'SEMAINE' | 'MOIS' | 'SEMESTRE' | 'ANNEE'; date?: string };
  const data: ServicesCliniqueView = await tableauDeBord.servicesClinique(req.user!.userId, periode, date);
  res.json({ success: true, data });
});

// Lot 3 (2026-12-14) : l affluence, l origine des patients, les consultations
// de chaque medecin, le temps de reponse de l accueil, l argent.
router.get('/tableau-de-bord/details', requireRole('ADMIN_STRUCTURE'), validateQuery(financesQuerySchema), async (req: AuthRequest, res: Response) => {
  const { periode, date } = req.query as unknown as { periode: 'JOUR' | 'SEMAINE' | 'MOIS' | 'SEMESTRE' | 'ANNEE'; date?: string };
  const data: DetailsCliniqueView = await tableauDeBord.detailsClinique(req.user!.userId, periode, date);
  res.json({ success: true, data });
});

// Lot 5b (2026-12-04) : le bordereau mensuel d un assureur, a imprimer et lui envoyer.
router.get('/assurances/:idAssureur/bordereau', gardeGestion('GESTION_FINANCES'), async (req: AuthRequest, res: Response) => {
  const mois = typeof req.query['mois'] === 'string' ? req.query['mois'] : '';
  const html = await finances.bordereauAssureur(req.user!.userId, String(req.params['idAssureur']), mois);
  res.type('html').send(html);
});

// Lot 6a (2026-12-04) : ses categories de chambre, ses chambres et leurs lits.
router.get('/categories-chambre', gardeGestion('GESTION_CHAMBRES'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await chambres.listerCategories(req.user!.userId) });
});

router.post('/categories-chambre', gardeGestion('GESTION_CHAMBRES'), validateBody(creerCategorieChambreSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await chambres.creerCategorie(req.user!.userId, req.body) });
});

router.patch('/categories-chambre/:id', gardeGestion('GESTION_CHAMBRES'), validateBody(modifierCategorieChambreSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await chambres.modifierCategorie(req.user!.userId, String(req.params['id']), req.body) });
});

router.get('/chambres', gardeGestion('GESTION_CHAMBRES'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await chambres.listerChambres(req.user!.userId) });
});

router.post('/chambres', gardeGestion('GESTION_CHAMBRES'), validateBody(creerChambreSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await chambres.creerChambre(req.user!.userId, req.body) });
});

router.patch('/chambres/:id', gardeGestion('GESTION_CHAMBRES'), validateBody(modifierChambreSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await chambres.modifierChambre(req.user!.userId, String(req.params['id']), req.body) });
});

router.post('/chambres/:id/lits', gardeGestion('GESTION_CHAMBRES'), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await chambres.ajouterLit(req.user!.userId, String(req.params['id'])) });
});

router.patch('/lits/:id', gardeGestion('GESTION_CHAMBRES'), validateBody(modifierLitSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await chambres.modifierLit(req.user!.userId, String(req.params['id']), req.body) });
});

// Les metiers de l'etablissement (2026-12-04) : crees par l'administrateur,
// sur un metier de base, avec des permissions cochees dans une liste fixe.
router.get('/metiers', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await metiers.listerMetiers(req.user!.userId) });
});

router.post('/metiers', requireRole('ADMIN_STRUCTURE'), validateBody(creerMetierSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await metiers.creerMetier(req.user!.userId, req.body) });
});

router.patch('/metiers/:id', requireRole('ADMIN_STRUCTURE'), validateBody(modifierMetierSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await metiers.modifierMetier(req.user!.userId, String(req.params['id']), req.body) });
});

// Ses horaires d'ouverture, montres sur la carte publique.
router.get('/mes-horaires', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data = await carte.horairesDeMaStructure(req.user!.userId);
  res.json({ success: true, data });
});

router.put('/mes-horaires', requireRole('ADMIN_STRUCTURE'), validateBody(definirHorairesSchema), async (req: AuthRequest, res: Response) => {
  const data = await carte.definirHorairesDeMaStructure(req.user!.userId, req.body);
  res.json({ success: true, data, message: 'Horaires enregistres' });
});

router.get('/stats', requireRole('ADMIN_STRUCTURE'), async (req: AuthRequest, res: Response) => {
  const data: StatsStructureView = await service.getStatsStructure(req.user!.userId);
  res.json({ success: true, data });
});

// ── Le dossier reglementaire d'une structure ───────────────────────
//
// **Les pieces ne sont pas publiques.** Un agrement porte le nom du
// responsable, parfois son numero de diplome et l'adresse exacte du local. Le
// fichier vit dans `stockage-prive/`, jamais sous `uploads/` qui est servi
// sans authentification, et chaque lecture est journalisee.

/**
 * La structure dont l'appelant repond, pour ouvrir son dossier.
 *
 * Le titulaire d'une officine n'a pas d'espace d'administration de structure :
 * sans cette route, son ecran ne saurait pas quel dossier demander.
 */
router.get('/mon-dossier/structure', requireRole('ADMIN_STRUCTURE', 'PHARMACIEN'), async (req: AuthRequest, res: Response) => {
  const data = await piecesAgrement.maStructure(req.user!);
  res.json({ success: true, data });
});

/**
 * L'etat du dossier : ce qui est depose, ce qui manque.
 *
 * Ouverte au `PHARMACIEN` depuis que le titulaire d'une officine porte ce
 * role et non celui d'administrateur de structure : c'est lui qui renouvelle
 * son agrement. Le service verifie qu'il s'agit bien **de sa** structure, et
 * que le demandeur est le titulaire - l'adjoint et le caissier portent le
 * meme role que lui.
 */
router.get('/structures/:id/dossier', requireRole('SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_STRUCTURE', 'PHARMACIEN'), async (req: AuthRequest, res: Response) => {
  const data = await piecesAgrement.dossierPour(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

/**
 * Deposer ou remplacer des pieces apres la creation.
 *
 * Deux usages : completer le dossier d'une structure anterieure a cette regle,
 * et **remplacer un agrement renouvele** — le ministere prevoit un
 * renouvellement periodique. Le perimetre est verifie dans le service : un
 * administrateur de structure ne depose que pour la sienne.
 */
router.post('/structures/:id/pieces', requireRole('SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_STRUCTURE', 'PHARMACIEN'), recevoirPiecesAgrement, async (req: AuthRequest, res: Response) => {
  const fichiers = (req.files ?? []) as piecesAgrement.FichierRecu[];
  const libelles = (req.body ?? {}) as Record<string, string | undefined>;
  const data = await piecesAgrement.deposerPieces(req.user!, req.params['id'] as string, fichiers, libelles);
  res.status(201).json({ success: true, data });
});

/** Le contenu d'une piece. Jamais une URL devinable : une route gardee. */
router.get('/pieces/:id', requireRole('SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_STRUCTURE', 'PHARMACIEN'), async (req: AuthRequest, res: Response) => {
  const { contenu } = await piecesAgrement.lirePiece(req.user!, req.params['id'] as string);
  // Le type lu dans les octets : la photo du responsable est une image. Un
  // contenu non reconnu part en telechargement, jamais interprete.
  res.setHeader('Content-Type', typeMimeReel(contenu) ?? 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Content-Disposition', 'inline');
  res.send(contenu);
});

router.get('/structures', requireRole('SUPER_ADMIN', 'ADMIN_NATIONAL'), async (_req: AuthRequest, res: Response) => {
  const data: StructureAdminView[] = await service.getStructures();
  res.json({ success: true, data });
});

/**
 * Creer une structure, avec son dossier reglementaire si elle en doit un.
 *
 * L'ordre des middlewares n'est pas indifferent : `multer` d'abord, car lui
 * seul sait lire un corps `multipart/form-data` ; puis `corpsJsonMultipart`,
 * qui remet a sa place l'objet envoye dans le champ `donnees` — un corps
 * multipart ne porte que des chaines plates, donc pas d'objet `admin`
 * imbrique ; puis seulement la validation du schema.
 *
 * Une structure publique continue de poster du JSON ordinaire : elle n'a
 * aucune piece a fournir, et les deux middlewares la laissent passer.
 */
router.post('/structures', requireRole('SUPER_ADMIN'), recevoirPiecesAgrement, corpsJsonMultipart, validateBody(createStructureSchema), async (req: AuthRequest, res: Response) => {
  // Seules les pieces exigees a la creation : elles ont un type connu et
  // n'ont pas besoin de libelle. Une piece libre se depose ensuite, par
  // `POST /structures/:id/pieces`, ou le libelle arrive avec le fichier.
  const fichiers = (req.files ?? []) as piecesAgrement.FichierRecu[];
  const data: CreationStructureView = await service.creerStructureAvecAdmin(req.body, fichiers);
  res.status(201).json({ success: true, data });
});

router.post('/pharmacies', requireRole('SUPER_ADMIN'), recevoirPiecesAgrement, corpsJsonMultipart, validateBody(createPharmacieSchema), async (req: AuthRequest, res: Response) => {
  const fichiers = (req.files ?? []) as piecesAgrement.FichierRecu[];
  const data: CreationPharmacieView = await service.creerPharmacieAvecPharmacien(req.user!, req.body, fichiers);
  res.status(201).json({ success: true, data });
});

// Le renommage direct (2026-12-31) : garde parmi les demandes de changement
// de nom, et au journal, avec l'objectif et l'explication.
router.post('/structures/:id/nom', requireRole('SUPER_ADMIN'), validateBody(renommerStructureSchema), async (req: AuthRequest, res: Response) => {
  const data = await demandesNom.renommerStructure(req.user!, String(req.params.id), req.body);
  res.json({ success: true, data, message: 'Nom changé' });
});

router.put('/structures/:id', requireRole('SUPER_ADMIN'), validateBody(updateStructureSchema), async (req: AuthRequest, res: Response) => {
  const data: StructureAdminView = await service.modifierStructure(String(req.params.id), req.body);
  res.json({ success: true, data });
});

/**
 * Accorder ou retirer le partenariat.
 *
 * Reserve a l'administration nationale : c'est elle qui conventionne, et le
 * drapeau ouvre l'acces aux commandes du quartier.
 */
router.put('/structures/:id/partenariat', requireRole('SUPER_ADMIN', 'ADMIN_NATIONAL'), validateBody(definirPartenariatSchema), async (req: AuthRequest, res: Response) => {
  const data = await service.definirPartenariat(String(req.params.id), req.body.estPartenaire);
  res.json({ success: true, data });
});

router.delete('/structures/:id', requireRole('SUPER_ADMIN'), async (req: AuthRequest, res: Response) => {
  await service.supprimerStructure(String(req.params.id));
  res.json({ success: true, message: 'Structure desactivee' });
});

/**
 * Supprimer une structure (2026-11-29). Definitif, contrairement a la
 * desactivation ci-dessus (que la route DELETE fait, malgre son nom) : la
 * structure ne se reactive plus, et chacun de ses comptes est supprime avec
 * elle, e-mail et telephone liberes. Son responsable est prevenu par e-mail.
 */
router.post('/structures/:id/suppression', requireRole('SUPER_ADMIN'), validateBody(supprimerSchema), async (req: AuthRequest, res: Response) => {
  const data: SuppressionStructureView = await suppression.supprimerStructure(
    { userId: req.user!.userId, role: req.user!.role },
    String(req.params.id),
    req.body.motif as string,
  );
  res.json({ success: true, data, message: 'Structure supprimee.' });
});

// ── Parametres globaux de la plateforme (page Parametres du super-admin) ──
router.get('/parametres', requireRole('SUPER_ADMIN'), async (_req: AuthRequest, res: Response) => {
  const data: ParametresSystemeView = await parametresService.getParametres();
  res.json({ success: true, data });
});

router.put('/parametres', requireRole('SUPER_ADMIN'), validateBody(updateParametresSystemeSchema), async (req: AuthRequest, res: Response) => {
  const data: ParametresSystemeView = await parametresService.modifierParametres(req.user!.userId, req.body);
  res.json({ success: true, data });
});

// ── Le code d'application des admins de structure (2026-12-28) : le super admin seul ──
router.get('/securite-connexion', requireRole('SUPER_ADMIN'), async (_req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await securiteConnexion.etatSecuriteConnexion() });
});

router.put('/securite-connexion', requireRole('SUPER_ADMIN'), validateBody(modifierSecuriteConnexionSchema), async (req: AuthRequest, res: Response) => {
  const data = await securiteConnexion.modifierSecuriteConnexion(req.user!.userId, req.body);
  res.json({ success: true, data });
});

// ── Les textes des ecrans (2026-12-12) : le super-admin seul ──
router.get('/textes-site', requireRole('SUPER_ADMIN'), async (_req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await textesSite.versionsEnService() });
});

router.get('/textes-site/historique', requireRole('SUPER_ADMIN'), async (req: AuthRequest, res: Response) => {
  const cle = typeof req.query['cle'] === 'string' ? req.query['cle'] : '';
  const langue = typeof req.query['langue'] === 'string' ? req.query['langue'] : '';
  res.json({ success: true, data: await textesSite.historique(cle, langue) });
});

router.put('/textes-site', requireRole('SUPER_ADMIN'), validateBody(publierTexteSiteSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await textesSite.publier(req.user!.userId, req.body) });
});

// Logo de la plateforme (champ multipart "logo") : redimensionne, enregistre
// dans Parametres > Identite, renvoie l'identite a jour.
router.post('/parametres/logo', requireRole('SUPER_ADMIN'), (req: AuthRequest, res: Response, next: NextFunction) => {
  uploadLogo(req, res, (err: unknown) => {
    if (err) {
      const message =
        err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
          ? 'Image trop volumineuse (2 Mo maximum).'
          : err instanceof Error ? err.message : 'Échec du téléversement.';
      next(new ValidationError(message));
      return;
    }
    next();
  });
}, uploadLogoController);

// ── Les images des pages publiques (Parametres > Images) ─────────────
// Remplacer (champ multipart « image »), revenir a l'image d'origine, et
// decrire l'image pour qui ne la voit pas. Le service refuse un emplacement
// inconnu et une image trop petite.
router.post('/parametres/visuels/:emplacement', requireRole('SUPER_ADMIN'), (req: AuthRequest, res: Response, next: NextFunction) => {
  uploadVisuel(req, res, (err: unknown) => {
    if (err) {
      const message =
        err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
          ? 'Image trop volumineuse (8 Mo maximum).'
          : err instanceof Error ? err.message : 'Échec du téléversement.';
      next(new ValidationError(message));
      return;
    }
    next();
  });
}, async (req: AuthRequest, res: Response) => {
  if (!req.file) throw new ValidationError('Aucune image reçue.');
  const data: ParametresVisuelsView = await visuels.remplacerVisuel(req.user!.userId, req.params['emplacement'] as string, req.file.buffer);
  res.json({ success: true, data });
});

router.put('/parametres/visuels/:emplacement/description', requireRole('SUPER_ADMIN'), validateBody(decrireVisuelSchema),
  async (req: AuthRequest, res: Response) => {
    const data: ParametresVisuelsView = await visuels.decrireVisuel(
      req.user!.userId, req.params['emplacement'] as string, req.body.description,
    );
    res.json({ success: true, data });
  });

router.delete('/parametres/visuels/:emplacement', requireRole('SUPER_ADMIN'), async (req: AuthRequest, res: Response) => {
  const data: ParametresVisuelsView = await visuels.retablirVisuel(req.user!.userId, req.params['emplacement'] as string);
  res.json({ success: true, data });
});

export default router;
