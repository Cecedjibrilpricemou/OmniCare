import * as appro from '../services/approvisionnement.service';
import * as importStock from '../services/import-stock.service';
import * as lecture from '../services/lecture-facture.service';
import { recevoirFacture } from '../middlewares/upload.middleware';
import { ValidationError } from '../utils/app-error';
import * as pharmacien from '../services/pharmacien.service';
import * as vente from '../services/vente.service';
import * as caisse from '../services/caisse.service';
import * as caisseMouvements from '../services/caisse-mouvements.service';
import * as achats from '../services/achats.service';
import * as comptes from '../services/argent-officine.service';
import type {
  LectureFactureView,
  HorairesOfficineView,
  PositionOfficineView,
  ApprovisionnementView,
  LotStockView,
  PeremptionProcheView,
  TableauDeBordOfficineView,
  VenteComptoirView,
  RayonOfficineView,
  PalmaresVentesView,
  SessionCaisseView,
  RapportCaisseView,
  PeriodeFinances,
} from '@baobaoheath/shared-types';
import { creerApprovisionnementSchema, declarerGardeSchema, definirHorairesSchema, definirPositionSchema, finirGardeSchema, rapprocherProduitsSchema } from '../validators/api.schemas';
import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middlewares/auth.middleware';
import { requireOfficineRole, requireRole } from '../middlewares/rbac.middleware';
import { validateBody, validateQuery } from '../middlewares/validate.middleware';
import * as ctrl from '../controllers/pharmacien.controller';
import {
  annulerVenteSchema,
  rembourserVenteSchema,
  createAgentPharmacieSchema,
  creerVenteSchema,
  delivrerOrdonnanceSchema,
  refuserLigneSchema,
  substituerLigneSchema,
  reapprovisionnerStockSchema,
  verifierOrdonnanceSchema,
  etatAgentSchema,
  permissionTemporaireAgentSchema,
  roleAgentSchema,
  creerProduitOfficineSchema,
  modifierProduitOfficineSchema,
  ouvrirSessionCaisseSchema,
  cloturerSessionCaisseSchema,
  rapportCaisseQuerySchema,
  creerMouvementCaisseSchema,
  enregistrerFournisseurSchema,
  creerCommandeFournisseurSchema,
  recevoirCommandeSchema,
  creerRetourFournisseurSchema,
  payerFournisseurSchema,
  creerDepenseSchema,
  depenseProgrammeeSchema,
  motifArgentSchema,
  moisQuerySchema,
  deciderMouvementCaisseSchema,
  controleCaisseQuerySchema,
  ajusterLotStockSchema,
  declarerSortieStockSchema,
  quarantaineLotSchema,
  lancerRappelLotSchema,
  ouvrirInventaireSchema,
  compterInventaireSchema,
  mouvementsStockQuerySchema,
  creerRayonSchema,
  renommerRayonSchema,
  rangementStockSchema,
  palmaresQuerySchema,
  equipesSoinsSchema,
  seuilsStockSchema,
  equipeAgentSchema,
} from '../validators/api.schemas';
import * as equipes from '../services/equipes-officine.service';
import * as seuils from '../services/seuils-stock.service';
import * as gardesPharmacie from '../services/gardes-pharmacie.service';
import * as stockJuste from '../services/stock-juste.service';
import * as inventaires from '../services/inventaire.service';
import * as rayons from '../services/rayons-officine.service';
import * as recuVente from '../services/recu-vente.service';
import { palmaresVentes } from '../services/palmares-ventes.service';
import type { FiltrePalmares } from '../services/palmares-ventes.service';

const router = Router();
const requireTitulaire = requireOfficineRole('TITULAIRE');
const requireTitulaireOuAdjoint = requireOfficineRole('TITULAIRE', 'ADJOINT');
const requirePersonnelClinique = requireOfficineRole('TITULAIRE', 'ADJOINT', 'PREPARATEUR');
const requirePersonnelCaisse = requireOfficineRole('TITULAIRE', 'ADJOINT', 'PREPARATEUR', 'CAISSIER');

router.use(authenticate);
router.use(requireRole('PHARMACIEN'));

router.get('/scan/:qrCode', requirePersonnelClinique, ctrl.scanPatientController);
// EF-07-01 : controle d'une ordonnance presentee sans QR patient (papier,
// ordonnance d'un proche). Declaree avant `/ordonnances/:id/...` pour que
// « verifier » ne soit pas capture comme un identifiant.
router.post('/ordonnances/verifier', requirePersonnelClinique, validateBody(verifierOrdonnanceSchema), ctrl.verifierOrdonnanceController);
// EF-05-09 : `:id` designe ici l'ordonnance entiere, pas une ligne — un
// renouvellement rouvre tout le traitement.
router.post('/ordonnances/:id/renouveler', requirePersonnelClinique, ctrl.renouvelerOrdonnanceController);
// `:id` designe une ligne : la delivrance se fait medicament par medicament.
router.post('/ordonnances/:id/delivrer', requirePersonnelClinique, validateBody(delivrerOrdonnanceSchema), ctrl.delivrerOrdonnanceController);
// EF-07-04 / EF-07-05. Trois gestes distincts et nommes plutot qu'un seul
// avec des drapeaux : une substitution n'est pas une delivrance avec une
// option, et un refus n'est pas une delivrance de zero.
router.post('/ordonnances/:id/substituer', requirePersonnelClinique, validateBody(substituerLigneSchema), ctrl.substituerLigneController);
router.post('/ordonnances/:id/refuser', requirePersonnelClinique, validateBody(refuserLigneSchema), ctrl.refuserLigneController);
// ── Horaires d'ouverture ─────────────────────────────────────────────
// Le public voit ces horaires et s'en sert pour se deplacer : les annoncer
// engage l'officine, donc seul le titulaire les fixe. La lecture, elle, est
// ouverte a tout le personnel, qui doit pouvoir repondre au telephone.
router.get('/horaires', requirePersonnelClinique, async (req: AuthRequest, res: Response) => {
  const data: HorairesOfficineView = await pharmacien.getHorairesOfficine(req.user!.userId);
  res.json({ success: true, data });
});

router.put('/horaires', requireTitulaire, validateBody(definirHorairesSchema), async (req: AuthRequest, res: Response) => {
  const data: HorairesOfficineView = await pharmacien.definirHorairesOfficine(req.user!.userId, req.body);
  res.json({ success: true, data, message: 'Horaires enregistres' });
});

// ── A2 (2026-12-26) : les gardes de l'officine ────────────────────
// Le titulaire les declare ; l'equipe les lit pour renseigner au telephone.
router.get('/gardes', requirePersonnelCaisse, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await gardesPharmacie.mesGardes(req.user!) });
});

router.post('/gardes', requireTitulaire, validateBody(declarerGardeSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await gardesPharmacie.declarerGarde(req.user!, req.body), message: 'Garde declaree' });
});

router.put('/gardes/:id', requireTitulaire, validateBody(declarerGardeSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await gardesPharmacie.modifierGarde(req.user!, String(req.params.id), req.body), message: 'Garde modifiee' });
});

router.delete('/gardes/:id', requireTitulaire, async (req: AuthRequest, res: Response) => {
  await gardesPharmacie.supprimerGarde(req.user!, String(req.params.id));
  res.json({ success: true, message: 'Garde supprimee' });
});

router.post('/gardes/:id/finir', requireTitulaire, validateBody(finirGardeSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await gardesPharmacie.finirGarde(req.user!, String(req.params.id), req.body.motif), message: 'Garde finie' });
});

// ── Equipes de jour et de nuit (2026-12-05) ──────────────────
// Tout le personnel lit les heures ; le titulaire d'une officine
// independante les fixe. Celles d'une pharmacie rattachee a une clinique sont
// fixees par l'administrateur de la clinique (le service refuse ici).
router.get('/equipes', requirePersonnelCaisse, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await equipes.lireEquipesOfficine(req.user!) });
});

router.put('/equipes', requireTitulaire, validateBody(equipesSoinsSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await equipes.enregistrerEquipesOfficine(req.user!, req.body) });
});

// Lot B des parametres (2026-12-15) : les seuils du stock. L'equipe les lit
// (la page des peremptions part du delai de l'officine) ; le titulaire les fixe.
router.get('/seuils', requirePersonnelCaisse, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await seuils.lireSeuilsOfficine(req.user!) });
});

router.put('/seuils', requireTitulaire, validateBody(seuilsStockSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await seuils.definirSeuilsOfficine(req.user!, req.body) });
});

// ── Position sur la carte ────────────────────────────────────
// Le public se deplace jusqu'a ce marqueur : seul le titulaire le pose, comme
// pour les horaires. La lecture reste ouverte au personnel, qui renseigne les
// clients au telephone.
router.get('/position', requirePersonnelClinique, async (req: AuthRequest, res: Response) => {
  const data: PositionOfficineView = await pharmacien.getPositionOfficine(req.user!.userId);
  res.json({ success: true, data });
});

router.put('/position', requireTitulaire, validateBody(definirPositionSchema), async (req: AuthRequest, res: Response) => {
  const data: PositionOfficineView = await pharmacien.definirPositionOfficine(req.user!.userId, req.body);
  res.json({ success: true, data, message: 'Position enregistree' });
});

// ── Approvisionnement et peremptions (addendum, points 1.3 et 1.4) ───
// Saisie a la main, ou facture scannee : la lecture remplit le formulaire, le
// pharmacien relit et enregistre. Rien n'entre en stock a la lecture.
router.post('/approvisionnements/lecture', requireTitulaire, recevoirFacture, async (req: AuthRequest, res: Response) => {
  if (!req.file) throw new ValidationError('Joignez la facture (champ « facture »)');
  const data: LectureFactureView = await lecture.lireFacture(req.user!.userId, req.file.buffer);
  res.json({ success: true, data });
});

/** La facture scannee d'un approvisionnement de sa pharmacie. */
router.get('/approvisionnements/:id/facture', requireTitulaire, async (req: AuthRequest, res: Response) => {
  const { contenu, type } = await lecture.factureDeLApprovisionnement(req.user!.userId, req.params['id'] as string);
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(contenu);
});

router.post('/approvisionnements', requireTitulaire, validateBody(creerApprovisionnementSchema), async (req: AuthRequest, res: Response) => {
  const data: ApprovisionnementView = await appro.enregistrerApprovisionnement(req.user!, req.body);
  res.status(201).json({ success: true, data, message: 'Entree en stock enregistree' });
});

// Import du stock par Excel (2026-12-01) : retrouver les produits du fichier dans le catalogue.
router.post('/stocks/import/rapprocher', requireTitulaire, validateBody(rapprocherProduitsSchema), async (req: AuthRequest, res: Response) => {
  const data = await importStock.rapprocherProduits(req.user!, req.body.lignes);
  res.json({ success: true, data });
});

router.get('/approvisionnements', requireTitulaire, async (req: AuthRequest, res: Response) => {
  const data: ApprovisionnementView[] = await appro.listerApprovisionnements(req.user!);
  res.json({ success: true, data });
});

router.get('/peremptions', requirePersonnelClinique, async (req: AuthRequest, res: Response) => {
  const jours = typeof req.query['jours'] === 'string' ? Number(req.query['jours']) : undefined;
  const data: PeremptionProcheView[] = await appro.peremptionsProches(req.user!, Number.isFinite(jours) ? jours : undefined);
  res.json({ success: true, data });
});

router.get('/medicaments/:id/lots', async (req: AuthRequest, res: Response) => {
  const data: LotStockView[] = await appro.lotsDuMedicament(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

// ── Vente au comptoir et tableau de bord (addendum, points 1.1 et 1.2) ───
//
// `tableau-de-bord` est declare avant `/ventes/:id` pour qu'il ne soit pas
// capture comme un identifiant de vente.
router.get('/tableau-de-bord', async (req: AuthRequest, res: Response) => {
  const data: TableauDeBordOfficineView = await vente.tableauDeBord(req.user!);
  res.json({ success: true, data });
});

router.get('/caisse/session', requirePersonnelCaisse, async (req: AuthRequest, res: Response) => {
  const data: SessionCaisseView | null = await caisse.sessionCourante(req.user!);
  res.json({ success: true, data });
});

router.post('/caisse/sessions', requirePersonnelCaisse, validateBody(ouvrirSessionCaisseSchema), async (req: AuthRequest, res: Response) => {
  const data: SessionCaisseView = await caisse.ouvrirSession(req.user!, req.body);
  res.status(201).json({ success: true, data, message: 'Session de caisse ouverte' });
});

router.post('/caisse/sessions/:id/cloturer', requirePersonnelCaisse, validateBody(cloturerSessionCaisseSchema), async (req: AuthRequest, res: Response) => {
  const data: SessionCaisseView = await caisse.cloturerSession(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Session de caisse cloturee' });
});

// PH3 (2026-12-26) : les especes hors des ventes, le rapport Z d'une caisse
// cloturee et le controle du soir du titulaire.
router.get('/caisse/sessions/:id/mouvements', requirePersonnelCaisse, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await caisseMouvements.mouvementsSession(req.user!, String(req.params['id'])) });
});
router.post('/caisse/sessions/:id/mouvements', requirePersonnelCaisse, validateBody(creerMouvementCaisseSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisseMouvements.ajouterMouvement(req.user!, String(req.params['id']), req.body);
  res.status(201).json({ success: true, data, message: data.statut === 'EN_ATTENTE' ? "Sortie envoyee au titulaire pour accord" : 'Mouvement enregistre' });
});
router.post('/caisse/mouvements/:id/decision', requireTitulaire, validateBody(deciderMouvementCaisseSchema), async (req: AuthRequest, res: Response) => {
  const data = await caisseMouvements.deciderMouvement(req.user!, String(req.params['id']), req.body);
  res.json({ success: true, data, message: data.statut === 'VALIDE' ? 'Sortie acceptee' : 'Sortie refusee' });
});
router.get('/caisse/sessions/:id/rapport-z', requirePersonnelCaisse, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await caisseMouvements.rapportZ(req.user!, String(req.params['id'])) });
});
router.get('/caisse/controle', requireTitulaire, validateQuery(controleCaisseQuerySchema), async (req: AuthRequest, res: Response) => {
  const date = typeof req.query['date'] === 'string' ? req.query['date'] : undefined;
  res.json({ success: true, data: await caisseMouvements.controleSoir(req.user!, date) });
});
router.get('/caisse/rapport', requirePersonnelCaisse, validateQuery(rapportCaisseQuerySchema), async (req: AuthRequest, res: Response) => {
  const { periode, date } = req.query as { periode: PeriodeFinances; date?: string };
  const data: RapportCaisseView = await caisse.rapportCaisse(req.user!, periode, date);
  res.json({ success: true, data });
});

router.post('/ventes', validateBody(creerVenteSchema), async (req: AuthRequest, res: Response) => {
  const data: VenteComptoirView = await vente.creerVente(req.user!, req.body);
  res.status(201).json({ success: true, data, message: `Vente ${data.numero} enregistree` });
});

router.get('/ventes', async (req: AuthRequest, res: Response) => {
  const limite = typeof req.query['limite'] === 'string' ? Number(req.query['limite']) : undefined;
  const data: VenteComptoirView[] = await vente.listerVentes(req.user!, Number.isFinite(limite) ? limite : undefined);
  res.json({ success: true, data });
});

router.get('/ventes/:id', async (req: AuthRequest, res: Response) => {
  const data: VenteComptoirView = await vente.getVente(req.user!, req.params['id'] as string);
  res.json({ success: true, data });
});

// Correction d'une erreur de saisie, pas un retour client (EF-07-11) : les
// lots consommes sont remis exactement.
/**
 * Ou en est le paiement du client ?
 *
 * Le pharmacien a le client devant lui : la route interroge la passerelle et
 * repond tout de suite, au lieu d'attendre un rappel qui peut ne jamais
 * arriver.
 */
router.get('/ventes/:id/paiement', async (req: AuthRequest, res: Response) => {
  const data: VenteComptoirView = await vente.rafraichirPaiementVente(
    req.user!, req.params['id'] as string,
  );
  res.json({ success: true, data });
});

// Le reçu de la vente, au format d'un ticket de caisse (2026-11-24). Memes
// droits que la lecture de la vente : l'officine, et pour un agent ses ventes
// du jour.
router.get('/ventes/:id/recu', async (req: AuthRequest, res: Response) => {
  const html = await recuVente.documentRecuVente(req.user!, req.params['id'] as string);
  res.type('html').send(html);
});

// EF-08-07 : enregistrer un remboursement fait a la main, total ou partiel.
router.post('/ventes/:id/rembourser', validateBody(rembourserVenteSchema), async (req: AuthRequest, res: Response) => {
  const data: VenteComptoirView = await vente.rembourserVente(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Remboursement enregistre' });
});

router.post('/ventes/:id/annuler', validateBody(annulerVenteSchema), async (req: AuthRequest, res: Response) => {
  const data: VenteComptoirView = await vente.annulerVente(req.user!, req.params['id'] as string, req.body);
  res.json({ success: true, data, message: 'Vente annulee, stock remis' });
});

router.get('/stocks/mouvements', requireTitulaire, validateQuery(mouvementsStockQuerySchema), ctrl.getMouvementsStockController);
router.post('/stocks/lots/:idLot/ajuster', requireTitulaire, validateBody(ajusterLotStockSchema), ctrl.ajusterLotStockController);
// PH1 (2026-12-26) : un stock juste. Sortie sans vente (titulaire, adjoint),
// quarantaine (tout le personnel qui sert ; la levee, le titulaire), rappel.
router.post('/stocks/lots/:idLot/sortie', requireTitulaireOuAdjoint, validateBody(declarerSortieStockSchema), async (req: AuthRequest, res: Response) => {
  const data = await stockJuste.declarerSortie(req.user!, String(req.params['idLot']), req.body);
  res.status(201).json({ success: true, data, message: 'Sortie enregistree' });
});
router.post('/stocks/lots/:idLot/quarantaine', requirePersonnelClinique, validateBody(quarantaineLotSchema), async (req: AuthRequest, res: Response) => {
  await stockJuste.mettreEnQuarantaine(req.user!, String(req.params['idLot']), req.body.motif);
  res.json({ success: true, message: 'Lot en quarantaine' });
});
router.delete('/stocks/lots/:idLot/quarantaine', requireTitulaire, async (req: AuthRequest, res: Response) => {
  await stockJuste.leverQuarantaine(req.user!, String(req.params['idLot']));
  res.json({ success: true, message: 'Quarantaine levee' });
});
router.get('/stocks/lots/:idLot/rappel', requirePersonnelClinique, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await stockJuste.rappelDuLot(req.user!, String(req.params['idLot'])) });
});
router.post('/stocks/lots/:idLot/rappel', requireTitulaire, validateBody(lancerRappelLotSchema), async (req: AuthRequest, res: Response) => {
  const data = await stockJuste.lancerRappel(req.user!, String(req.params['idLot']), req.body.message);
  res.json({ success: true, data, message: 'Rappel envoye' });
});
router.get('/stocks', ctrl.getStocksController);
// PH4 (2026-12-26) : les achats. Le titulaire tient les fiches, recoit les
// livraisons et rend les lots ; l'adjoint prepare et envoie les commandes.
router.get('/fournisseurs', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.listerFournisseurs(req.user!) });
});
router.post('/fournisseurs', requireTitulaire, validateBody(enregistrerFournisseurSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await achats.creerFournisseur(req.user!, req.body), message: 'Fournisseur enregistre' });
});
router.put('/fournisseurs/:id', requireTitulaire, validateBody(enregistrerFournisseurSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.modifierFournisseur(req.user!, String(req.params['id']), req.body), message: 'Fournisseur modifie' });
});
router.get('/achats/prix/:idMedicament', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.comparerPrix(req.user!, String(req.params['idMedicament'])) });
});
router.get('/commandes-fournisseur/suggestion', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.suggestionCommande(req.user!) });
});
router.get('/commandes-fournisseur', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.listerCommandes(req.user!) });
});
router.post('/commandes-fournisseur', requireTitulaireOuAdjoint, validateBody(creerCommandeFournisseurSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await achats.creerCommande(req.user!, req.body), message: 'Commande preparee' });
});
router.get('/commandes-fournisseur/:id', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.commande(req.user!, String(req.params['id'])) });
});
router.post('/commandes-fournisseur/:id/envoyer', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.envoyerCommande(req.user!, String(req.params['id'])), message: 'Commande envoyee' });
});
router.post('/commandes-fournisseur/:id/annuler', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.annulerCommande(req.user!, String(req.params['id'])), message: 'Commande annulee' });
});
router.post('/commandes-fournisseur/:id/solder', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.solderCommande(req.user!, String(req.params['id'])), message: 'Commande soldee' });
});
router.post('/commandes-fournisseur/:id/reception', requireTitulaire, validateBody(recevoirCommandeSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.recevoirCommande(req.user!, String(req.params['id']), req.body), message: 'Livraison enregistree' });
});
router.get('/retours-fournisseur', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.listerRetours(req.user!) });
});
router.post('/retours-fournisseur', requireTitulaire, validateBody(creerRetourFournisseurSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await achats.creerRetour(req.user!, req.body), message: 'Retour enregistre' });
});
router.get('/retours-fournisseur/:id', requireTitulaireOuAdjoint, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await achats.retour(req.user!, String(req.params['id'])) });
});
// R5 (2026-12-26) : l'argent de la pharmacie, au titulaire seul.
const moisDeLaRequete = (req: AuthRequest) => String(req.query['mois']);
router.get('/comptes/dettes', requireTitulaire, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await comptes.dettesFournisseurs(req.user!) });
});
router.post('/comptes/paiements-fournisseur', requireTitulaire, validateBody(payerFournisseurSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await comptes.payerFournisseur(req.user!, req.body), message: 'Reglement enregistre' });
});
router.get('/comptes/depenses', requireTitulaire, validateQuery(moisQuerySchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await comptes.depensesDuMois(req.user!, moisDeLaRequete(req)) });
});
router.post('/comptes/depenses', requireTitulaire, validateBody(creerDepenseSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await comptes.creerDepense(req.user!, req.body), message: 'Depense enregistree' });
});
router.post('/comptes/depenses/:id/annuler', requireTitulaire, validateBody(motifArgentSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await comptes.annulerDepense(req.user!, String(req.params['id']), req.body.motif), message: 'Depense annulee' });
});
router.post('/comptes/depenses-programmees', requireTitulaire, validateBody(depenseProgrammeeSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await comptes.creerProgrammee(req.user!, req.body), message: 'Depense programmee' });
});
router.put('/comptes/depenses-programmees/:id', requireTitulaire, validateBody(depenseProgrammeeSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await comptes.modifierProgrammee(req.user!, String(req.params['id']), req.body), message: 'Depense programmee modifiee' });
});
router.get('/comptes/resultat', requireTitulaire, validateQuery(moisQuerySchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await comptes.resultatDuMois(req.user!, moisDeLaRequete(req)) });
});
router.get('/comptes/export', requireTitulaire, validateQuery(moisQuerySchema), async (req: AuthRequest, res: Response) => {
  const { nom, csv } = await comptes.exportComptable(req.user!, moisDeLaRequete(req));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${nom}"`);
  res.status(200).send(csv);
});
router.post('/comptes/mois/:mois/cloturer', requireTitulaire, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await comptes.cloturerMois(req.user!, String(req.params['mois'])), message: 'Mois cloture' });
});
router.post('/comptes/mois/:mois/rouvrir', requireTitulaire, validateBody(motifArgentSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await comptes.rouvrirMois(req.user!, String(req.params['mois']), req.body.motif), message: 'Mois rouvert' });
});
// PH2 (2026-12-26) : l'inventaire. Le titulaire ou l'adjoint ouvre la feuille,
// le personnel qui sert compte, le titulaire valide (definitif) ou annule.
router.get('/inventaires', requirePersonnelClinique, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: { ouvert: await inventaires.inventaireOuvert(req.user!), historique: await inventaires.historique(req.user!) } });
});
router.post('/inventaires', requireTitulaireOuAdjoint, validateBody(ouvrirInventaireSchema), async (req: AuthRequest, res: Response) => {
  res.status(201).json({ success: true, data: await inventaires.ouvrirInventaire(req.user!, req.body), message: 'Inventaire ouvert' });
});
router.get('/inventaires/:id', requirePersonnelClinique, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await inventaires.inventaire(req.user!, String(req.params['id'])) });
});
router.put('/inventaires/:id/comptes', requirePersonnelClinique, validateBody(compterInventaireSchema), async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await inventaires.compter(req.user!, String(req.params['id']), req.body), message: 'Comptage enregistre' });
});
router.post('/inventaires/:id/valider', requireTitulaire, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await inventaires.valider(req.user!, String(req.params['id'])), message: 'Inventaire valide' });
});
router.post('/inventaires/:id/annuler', requireTitulaire, async (req: AuthRequest, res: Response) => {
  res.json({ success: true, data: await inventaires.annuler(req.user!, String(req.params['id'])), message: 'Inventaire annule' });
});
// Le palmares des ventes (2026-11-28) : ce qui se vend, ce qui rapporte, ce
// qui dort. Il dit ce que gagne l'officine : le titulaire et l'adjoint.
router.get('/palmares', requireOfficineRole('TITULAIRE', 'ADJOINT'), validateQuery(palmaresQuerySchema), async (req: AuthRequest, res: Response) => {
  const data: PalmaresVentesView = await palmaresVentes(req.user!.userId, req.query as unknown as FiltrePalmares);
  res.json({ success: true, data });
});
// Les rayons (2026-11-23) : tout le personnel les voit, le titulaire les
// organise ; ranger un produit est un geste du comptoir comme de la reserve.
router.get('/rayons', async (req: AuthRequest, res: Response) => {
  const data: RayonOfficineView[] = await rayons.listerRayons(req.user!.userId);
  res.json({ success: true, data });
});
router.post('/rayons', requireTitulaire, validateBody(creerRayonSchema), async (req: AuthRequest, res: Response) => {
  const data: RayonOfficineView = await rayons.creerRayon(req.user!.userId, req.body);
  res.status(201).json({ success: true, data });
});
router.patch('/rayons/:id', requireTitulaire, validateBody(renommerRayonSchema), async (req: AuthRequest, res: Response) => {
  const data: RayonOfficineView = await rayons.renommerRayon(req.user!.userId, req.params['id'] as string, req.body);
  res.json({ success: true, data });
});
router.delete('/rayons/:id', requireTitulaire, async (req: AuthRequest, res: Response) => {
  await rayons.supprimerRayon(req.user!.userId, req.params['id'] as string);
  res.json({ success: true, message: 'Rayon retire ; ses produits restent en stock' });
});
router.patch('/stocks/:id/rangement', requirePersonnelClinique, validateBody(rangementStockSchema), async (req: AuthRequest, res: Response) => {
  const data = await rayons.rangerProduit(req.user!.userId, req.params['id'] as string, req.body);
  res.json({ success: true, data });
});
router.post('/stocks/reapprovisionner', requireTitulaire, validateBody(reapprovisionnerStockSchema), ctrl.reapprovisionnerStockController);
router.get('/ordonnances', requirePersonnelClinique, ctrl.getOrdonnancesController);
router.get('/medicaments', ctrl.getMedicamentsController);
router.post('/catalogue-local', requireTitulaire, validateBody(creerProduitOfficineSchema), ctrl.creerProduitOfficineController);
router.patch('/catalogue-local/:id', requireTitulaire, validateBody(modifierProduitOfficineSchema), ctrl.modifierProduitOfficineController);
router.delete('/catalogue-local/:id', requireTitulaire, ctrl.desactiverProduitOfficineController);
router.get('/connexions', requireTitulaire, ctrl.getJournalConnexionsController);
router.get('/agents', requireTitulaire, ctrl.getAgentsController);
router.post('/agents', requireTitulaire, validateBody(createAgentPharmacieSchema), ctrl.creerAgentController);
router.patch('/agents/:id/statut', requireTitulaire, validateBody(etatAgentSchema), ctrl.mettreAJourEtatAgentController);
router.put('/agents/:id/role-permanent', requireTitulaire, validateBody(roleAgentSchema), ctrl.changerRoleAgentController);
router.put('/agents/:id/permission-temporaire', requireTitulaire, validateBody(permissionTemporaireAgentSchema), ctrl.definirPermissionTemporaireController);
router.delete('/agents/:id/permission-temporaire', requireTitulaire, ctrl.revoquerPermissionTemporaireController);
// L'equipe de l'agent : jour, nuit, ou les deux (2026-12-05).
router.put('/agents/:id/equipe', requireTitulaire, validateBody(equipeAgentSchema), async (req: AuthRequest, res: Response) => {
  const data = await pharmacien.definirEquipeAgent(req.user!.userId, req.params['id'] as string, req.body.equipe);
  res.json({ success: true, data });
});

export default router;
