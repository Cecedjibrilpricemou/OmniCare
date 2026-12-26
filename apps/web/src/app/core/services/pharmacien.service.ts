// core/services/pharmacien.service.ts
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import type { CommandeFournisseurView, CreerCommandeFournisseurDto, CreerRetourFournisseurDto, EnregistrerFournisseurDto, FournisseurView, PrixFournisseurView, RecevoirCommandeDto, RetourFournisseurView, SuggestionCommandeView } from '@baobaoheath/shared-types';
import type { ControleSoirView, CreerMouvementCaisseDto, DeciderMouvementCaisseDto, MouvementCaisseView, RapportZView } from '@baobaoheath/shared-types';
import type { CompterInventaireDto, DeclarerSortieStockDto, InventaireResumeView, InventaireView, OuvrirInventaireDto, RappelLotView, SortieStockView } from '@baobaoheath/shared-types';
import { environment } from '../../../environments/environment';
import { PharmacieStock, MedicamentInfo, OrdonnanceDelivrance, DelivrancePayload } from '../models/pharmacien.model';
import { ApiResponse } from '../models/api.model';
import type { RangementStockDto, RayonOfficineView, RembourserVenteDto } from '@baobaoheath/shared-types';
import type { DeclarerGardeDto, GardePharmacieView, MesGardesView } from '@baobaoheath/shared-types';
import type { CreerDepenseDto, DepenseProgrammeeView, DepenseView, DepensesMoisView, DetteFournisseurView, DettesFournisseursView, EnregistrerDepenseProgrammeeDto, PayerFournisseurDto, ResultatMoisView } from '@baobaoheath/shared-types';
import type { HttpResponse } from '@angular/common/http';
import type { EquipeSoins, EquipesOfficineView, EquipesSoinsDto, PeriodeFinances, SeuilsStockDto, SeuilsStockView } from '@baobaoheath/shared-types';
import type {
  DefinirHorairesDto,
  DefinirPositionDto,
  HorairesOfficineView,
  PositionOfficineView,
  CommandeView,
  AnnulerVenteDto,
  CreateProduitOfficineDto,
  UpdateProduitOfficineDto,
  CategorieProduit,
  CarteAssuranceVerifieeView,
  PriseEnChargeView,
  ApprovisionnementView,
  LectureFactureView,
  CreerVenteDto,
  TableauDeBordOfficineView,
  VenteComptoirView,
  CreerApprovisionnementDto,
  LotStockView,
  PeremptionProcheView,
  OrdonnanceEnAttenteView,
  VerificationOrdonnanceView,
  VerifierOrdonnanceDto,
  SessionCaisseView,
  RapportCaisseView,
  AjusterLotStockDto,
  AjustementLotStockView,
  PalmaresVentesView,
  MouvementStockView,
  CreerDemandeProduitDto,
  DemandeProduitView,
} from '@baobaoheath/shared-types';

@Injectable({ providedIn: 'root' })
export class PharmacienService {
  private api = inject(ApiService);

  /** Ordonnances en attente des patients de la prefecture de la pharmacie. */
  getOrdonnancesEnAttente(): Observable<ApiResponse<OrdonnanceEnAttenteView[]>> {
    return this.api.get<ApiResponse<OrdonnanceEnAttenteView[]>>('/pharmacien/ordonnances');
  }

  scanQrCode(code: string): Observable<ApiResponse<OrdonnanceDelivrance>> {
    return this.api.get<ApiResponse<OrdonnanceDelivrance>>(`/pharmacien/scan/${code}`);
  }

  /**
   * EF-07-01 : controle d'une ordonnance papier, sans le QR du patient. La
   * reponse peut etre un refus motive (non signee, expiree, deja servie) : ce
   * n'est pas une erreur HTTP, le comptoir doit l'afficher tel quel.
   */
  verifierOrdonnance(dto: VerifierOrdonnanceDto): Observable<ApiResponse<VerificationOrdonnanceView>> {
    return this.api.post<ApiResponse<VerificationOrdonnanceView>>('/pharmacien/ordonnances/verifier', dto);
  }

  /**
   * Substituer un produit (EF-07-04).
   *
   * Le motif part avec : c'est le prescripteur qui le lira, et une
   * substitution muette est une modification de traitement decidee par
   * quelqu'un qui n'a pas vu le patient.
   */
  substituerLigne(
    idLigne: string,
    payload: { idMedicamentDelivre: string; quantiteDelivree?: number; motif: string },
  ): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>(`/pharmacien/ordonnances/${idLigne}/substituer`, payload);
  }

  /** Refuser une ligne (EF-07-05). Rien ne sort du stock, et on dit pourquoi. */
  refuserLigne(idLigne: string, motif: string): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>(`/pharmacien/ordonnances/${idLigne}/refuser`, { motif });
  }

  delivrerOrdonnance(idOrdonnance: string, payload: DelivrancePayload): Observable<ApiResponse<OrdonnanceDelivrance>> {
    return this.api.post<ApiResponse<OrdonnanceDelivrance>>(`/pharmacien/ordonnances/${idOrdonnance}/delivrer`, payload);
  }

  /**
   * EF-05-09 : ouvrir le cycle suivant. Le numero et le code ne changent pas —
   * c'est le meme papier que le patient represente.
   */
  renouvelerOrdonnance(idOrdonnance: string): Observable<ApiResponse<{ statut: string; renouvellementsRestants: number }>> {
    return this.api.post<ApiResponse<{ statut: string; renouvellementsRestants: number }>>(
      `/pharmacien/ordonnances/${idOrdonnance}/renouveler`, {}
    );
  }

  getStocks(): Observable<ApiResponse<PharmacieStock[]>> {
    return this.api.get<ApiResponse<PharmacieStock[]>>('/pharmacien/stocks');
  }

  /**
   * Le catalogue, pas le stock. L'API rend des medicaments a plat ; cette
   * methode annoncait `PharmacieStock[]` jusqu'au 2026-09-30, et tout
   * appelant qui lisait `m.medicament` recevait `undefined` sans erreur.
   */
  /** Demander l'ajout d'un medicament absent du catalogue national ; le super admin decide. */
  demanderAjoutProduit(dto: CreerDemandeProduitDto): Observable<ApiResponse<DemandeProduitView>> {
    return this.api.post<ApiResponse<DemandeProduitView>>('/demandes-produits', dto);
  }

  mesDemandesProduit(): Observable<ApiResponse<DemandeProduitView[]>> {
    return this.api.get<ApiResponse<DemandeProduitView[]>>('/demandes-produits/miennes');
  }

  getMedicaments(): Observable<ApiResponse<MedicamentInfo[]>> {
    return this.api.get<ApiResponse<MedicamentInfo[]>>('/pharmacien/medicaments');
  }

  creerProduitOfficine(dto: CreateProduitOfficineDto): Observable<ApiResponse<MedicamentInfo>> {
    return this.api.post<ApiResponse<MedicamentInfo>>('/pharmacien/catalogue-local', dto);
  }

  modifierProduitOfficine(id: string, dto: UpdateProduitOfficineDto): Observable<ApiResponse<MedicamentInfo>> {
    return this.api.patch<ApiResponse<MedicamentInfo>>(`/pharmacien/catalogue-local/${id}`, dto);
  }

  desactiverProduitOfficine(id: string): Observable<ApiResponse<void>> {
    return this.api.delete<ApiResponse<void>>(`/pharmacien/catalogue-local/${id}`);
  }

  reapprovisionner(payload: Record<string, unknown>): Observable<ApiResponse<PharmacieStock>> {
    return this.api.post<ApiResponse<PharmacieStock>>('/pharmacien/stocks/reapprovisionner', payload);
  }

  ajusterLotStock(idLot: string, dto: AjusterLotStockDto): Observable<ApiResponse<AjustementLotStockView>> {
    return this.api.post<ApiResponse<AjustementLotStockView>>(
      `/pharmacien/stocks/lots/${idLot}/ajuster`, dto);
  }

  // ── PH4 (2026-12-26) : les achats ──────────────────────────────────
  fournisseurs(): Observable<ApiResponse<FournisseurView[]>> {
    return this.api.get<ApiResponse<FournisseurView[]>>('/pharmacien/fournisseurs');
  }
  creerFournisseur(dto: EnregistrerFournisseurDto): Observable<ApiResponse<FournisseurView>> {
    return this.api.post<ApiResponse<FournisseurView>>('/pharmacien/fournisseurs', dto);
  }
  modifierFournisseur(id: string, dto: EnregistrerFournisseurDto): Observable<ApiResponse<FournisseurView>> {
    return this.api.put<ApiResponse<FournisseurView>>(`/pharmacien/fournisseurs/${id}`, dto);
  }
  comparerPrix(idMedicament: string): Observable<ApiResponse<PrixFournisseurView[]>> {
    return this.api.get<ApiResponse<PrixFournisseurView[]>>(`/pharmacien/achats/prix/${idMedicament}`);
  }
  suggestionCommande(): Observable<ApiResponse<SuggestionCommandeView[]>> {
    return this.api.get<ApiResponse<SuggestionCommandeView[]>>('/pharmacien/commandes-fournisseur/suggestion');
  }
  commandesFournisseur(): Observable<ApiResponse<CommandeFournisseurView[]>> {
    return this.api.get<ApiResponse<CommandeFournisseurView[]>>('/pharmacien/commandes-fournisseur');
  }
  commandeFournisseur(id: string): Observable<ApiResponse<CommandeFournisseurView>> {
    return this.api.get<ApiResponse<CommandeFournisseurView>>(`/pharmacien/commandes-fournisseur/${id}`);
  }
  creerCommandeFournisseur(dto: CreerCommandeFournisseurDto): Observable<ApiResponse<CommandeFournisseurView>> {
    return this.api.post<ApiResponse<CommandeFournisseurView>>('/pharmacien/commandes-fournisseur', dto);
  }
  actionCommandeFournisseur(id: string, action: 'envoyer' | 'annuler' | 'solder'): Observable<ApiResponse<CommandeFournisseurView>> {
    return this.api.post<ApiResponse<CommandeFournisseurView>>(`/pharmacien/commandes-fournisseur/${id}/${action}`, {});
  }
  recevoirCommandeFournisseur(id: string, dto: RecevoirCommandeDto): Observable<ApiResponse<CommandeFournisseurView>> {
    return this.api.post<ApiResponse<CommandeFournisseurView>>(`/pharmacien/commandes-fournisseur/${id}/reception`, dto);
  }
  retoursFournisseur(): Observable<ApiResponse<RetourFournisseurView[]>> {
    return this.api.get<ApiResponse<RetourFournisseurView[]>>('/pharmacien/retours-fournisseur');
  }
  retourFournisseur(id: string): Observable<ApiResponse<RetourFournisseurView>> {
    return this.api.get<ApiResponse<RetourFournisseurView>>(`/pharmacien/retours-fournisseur/${id}`);
  }
  creerRetourFournisseur(dto: CreerRetourFournisseurDto): Observable<ApiResponse<RetourFournisseurView>> {
    return this.api.post<ApiResponse<RetourFournisseurView>>('/pharmacien/retours-fournisseur', dto);
  }

  // R5 (2026-12-26) : l'argent de la pharmacie.
  dettesFournisseurs(): Observable<ApiResponse<DettesFournisseursView>> {
    return this.api.get<ApiResponse<DettesFournisseursView>>('/pharmacien/comptes/dettes');
  }
  payerFournisseur(dto: PayerFournisseurDto): Observable<ApiResponse<DetteFournisseurView>> {
    return this.api.post<ApiResponse<DetteFournisseurView>>('/pharmacien/comptes/paiements-fournisseur', dto);
  }
  depensesDuMois(mois: string): Observable<ApiResponse<DepensesMoisView>> {
    return this.api.get<ApiResponse<DepensesMoisView>>('/pharmacien/comptes/depenses', { mois });
  }
  creerDepense(dto: CreerDepenseDto): Observable<ApiResponse<DepenseView>> {
    return this.api.post<ApiResponse<DepenseView>>('/pharmacien/comptes/depenses', dto);
  }
  annulerDepense(id: string, motif: string): Observable<ApiResponse<DepenseView>> {
    return this.api.post<ApiResponse<DepenseView>>(`/pharmacien/comptes/depenses/${id}/annuler`, { motif });
  }
  creerDepenseProgrammee(dto: EnregistrerDepenseProgrammeeDto): Observable<ApiResponse<DepenseProgrammeeView>> {
    return this.api.post<ApiResponse<DepenseProgrammeeView>>('/pharmacien/comptes/depenses-programmees', dto);
  }
  modifierDepenseProgrammee(id: string, dto: EnregistrerDepenseProgrammeeDto): Observable<ApiResponse<DepenseProgrammeeView>> {
    return this.api.put<ApiResponse<DepenseProgrammeeView>>(`/pharmacien/comptes/depenses-programmees/${id}`, dto);
  }
  resultatDuMois(mois: string): Observable<ApiResponse<ResultatMoisView>> {
    return this.api.get<ApiResponse<ResultatMoisView>>('/pharmacien/comptes/resultat', { mois });
  }
  exportComptable(mois: string): Observable<HttpResponse<Blob>> {
    return this.api.getFichier('/pharmacien/comptes/export', { mois });
  }
  actionMois(mois: string, action: 'cloturer' | 'rouvrir', motif?: string): Observable<ApiResponse<ResultatMoisView>> {
    return this.api.post<ApiResponse<ResultatMoisView>>(`/pharmacien/comptes/mois/${mois}/${action}`, motif ? { motif } : {});
  }

  // ── PH3 (2026-12-26) : la caisse hors des ventes ───────────────────
  mouvementsCaisse(idSession: string): Observable<ApiResponse<MouvementCaisseView[]>> {
    return this.api.get<ApiResponse<MouvementCaisseView[]>>(`/pharmacien/caisse/sessions/${idSession}/mouvements`);
  }
  ajouterMouvementCaisse(idSession: string, dto: CreerMouvementCaisseDto): Observable<ApiResponse<MouvementCaisseView>> {
    return this.api.post<ApiResponse<MouvementCaisseView>>(`/pharmacien/caisse/sessions/${idSession}/mouvements`, dto);
  }
  deciderMouvementCaisse(id: string, dto: DeciderMouvementCaisseDto): Observable<ApiResponse<MouvementCaisseView>> {
    return this.api.post<ApiResponse<MouvementCaisseView>>(`/pharmacien/caisse/mouvements/${id}/decision`, dto);
  }
  rapportZ(idSession: string): Observable<ApiResponse<RapportZView>> {
    return this.api.get<ApiResponse<RapportZView>>(`/pharmacien/caisse/sessions/${idSession}/rapport-z`);
  }
  controleCaisse(date?: string): Observable<ApiResponse<ControleSoirView>> {
    return this.api.get<ApiResponse<ControleSoirView>>('/pharmacien/caisse/controle', date ? { date } : undefined);
  }

  // ── PH2 (2026-12-26) : l'inventaire ───────────────────────────────
  inventaires(): Observable<ApiResponse<{ ouvert: InventaireView | null; historique: InventaireResumeView[] }>> {
    return this.api.get<ApiResponse<{ ouvert: InventaireView | null; historique: InventaireResumeView[] }>>('/pharmacien/inventaires');
  }
  ouvrirInventaire(dto: OuvrirInventaireDto): Observable<ApiResponse<InventaireView>> {
    return this.api.post<ApiResponse<InventaireView>>('/pharmacien/inventaires', dto);
  }
  inventaire(id: string): Observable<ApiResponse<InventaireView>> {
    return this.api.get<ApiResponse<InventaireView>>(`/pharmacien/inventaires/${id}`);
  }
  compterInventaire(id: string, dto: CompterInventaireDto): Observable<ApiResponse<InventaireView>> {
    return this.api.put<ApiResponse<InventaireView>>(`/pharmacien/inventaires/${id}/comptes`, dto);
  }
  validerInventaire(id: string): Observable<ApiResponse<InventaireView>> {
    return this.api.post<ApiResponse<InventaireView>>(`/pharmacien/inventaires/${id}/valider`, {});
  }
  annulerInventaire(id: string): Observable<ApiResponse<InventaireView>> {
    return this.api.post<ApiResponse<InventaireView>>(`/pharmacien/inventaires/${id}/annuler`, {});
  }

  // ── PH1 (2026-12-26) : un stock juste ─────────────────────────────
  declarerSortie(idLot: string, dto: DeclarerSortieStockDto): Observable<ApiResponse<SortieStockView>> {
    return this.api.post<ApiResponse<SortieStockView>>(`/pharmacien/stocks/lots/${idLot}/sortie`, dto);
  }
  mettreEnQuarantaine(idLot: string, motif: string): Observable<ApiResponse<void>> {
    return this.api.post<ApiResponse<void>>(`/pharmacien/stocks/lots/${idLot}/quarantaine`, { motif });
  }
  leverQuarantaine(idLot: string): Observable<ApiResponse<void>> {
    return this.api.delete<ApiResponse<void>>(`/pharmacien/stocks/lots/${idLot}/quarantaine`);
  }
  rappelDuLot(idLot: string): Observable<ApiResponse<RappelLotView>> {
    return this.api.get<ApiResponse<RappelLotView>>(`/pharmacien/stocks/lots/${idLot}/rappel`);
  }
  lancerRappel(idLot: string, message: string): Observable<ApiResponse<RappelLotView>> {
    return this.api.post<ApiResponse<RappelLotView>>(`/pharmacien/stocks/lots/${idLot}/rappel`, { message });
  }

  /**
   * Le reçu d'une vente, au format ticket de caisse (2026-11-24) : il s'ouvre
   * dans un onglet, pret pour l'imprimante du comptoir.
   */
  ouvrirRecuVente(idVente: string): void {
    window.open(`${environment.apiUrl}/pharmacien/ventes/${idVente}/recu`, '_blank', 'noopener');
  }

  // ── Les rayons et le rangement (2026-11-23) ─────────────────────
  getRayons(): Observable<ApiResponse<RayonOfficineView[]>> {
    return this.api.get<ApiResponse<RayonOfficineView[]>>('/pharmacien/rayons');
  }

  creerRayon(dto: { nom: string; categorie: RayonOfficineView['categorie'] }): Observable<ApiResponse<RayonOfficineView>> {
    return this.api.post<ApiResponse<RayonOfficineView>>('/pharmacien/rayons', dto);
  }

  renommerRayon(id: string, dto: { nom: string }): Observable<ApiResponse<RayonOfficineView>> {
    return this.api.patch<ApiResponse<RayonOfficineView>>(`/pharmacien/rayons/${id}`, dto);
  }

  supprimerRayon(id: string): Observable<ApiResponse<void>> {
    return this.api.delete<ApiResponse<void>>(`/pharmacien/rayons/${id}`);
  }

  rangerProduit(idStock: string, dto: RangementStockDto): Observable<ApiResponse<unknown>> {
    return this.api.patch<ApiResponse<unknown>>(`/pharmacien/stocks/${idStock}/rangement`, dto);
  }

  /** Le palmares des ventes (2026-11-28) : periode, et filtre famille ou rayon. */
  getPalmares(filtre: { jours: number; categorie?: string; idRayon?: string }): Observable<ApiResponse<PalmaresVentesView>> {
    const params: Record<string, string> = { jours: String(filtre.jours) };
    if (filtre.categorie) params['categorie'] = filtre.categorie;
    if (filtre.idRayon) params['idRayon'] = filtre.idRayon;
    return this.api.get<ApiResponse<PalmaresVentesView>>('/pharmacien/palmares', params);
  }

  getMouvementsStock(limite = 100): Observable<ApiResponse<MouvementStockView[]>> {
    return this.api.get<ApiResponse<MouvementStockView[]>>(
      '/pharmacien/stocks/mouvements', { limite: String(limite) });
  }

  // ── Approvisionnement et peremptions (addendum, points 1.3 et 1.4) ──

  /** Enregistre une facture : chaque ligne devient un lot. */
  /**
   * La facture scannee ou en PDF, lue par le serveur. **Rien n'entre en
   * stock** : la reponse remplit le formulaire, que le titulaire relit.
   */
  lireFacture(fichier: File): Observable<ApiResponse<LectureFactureView>> {
    const corps = new FormData();
    corps.append('facture', fichier);
    return this.api.post<ApiResponse<LectureFactureView>>('/pharmacien/approvisionnements/lecture', corps);
  }

  /** La facture gardee d'un approvisionnement, pour la revoir. */
  factureApprovisionnement(id: string): Observable<Blob> {
    return this.api.getBlob(`/pharmacien/approvisionnements/${encodeURIComponent(id)}/facture`);
  }

  /** Import du stock par Excel : retrouver les produits du fichier dans le catalogue. */
  rapprocherProduitsImport(lignes: { codeBarres?: string; amm?: string; libelle?: string }[]): Observable<ApiResponse<{ idMedicament: string | null; libelle: string | null; par: string | null }[]>> {
    return this.api.post<ApiResponse<{ idMedicament: string | null; libelle: string | null; par: string | null }[]>>('/pharmacien/stocks/import/rapprocher', { lignes });
  }

  enregistrerApprovisionnement(dto: CreerApprovisionnementDto): Observable<ApiResponse<ApprovisionnementView>> {
    return this.api.post<ApiResponse<ApprovisionnementView>>('/pharmacien/approvisionnements', dto);
  }

  getApprovisionnements(): Observable<ApiResponse<ApprovisionnementView[]>> {
    return this.api.get<ApiResponse<ApprovisionnementView[]>>('/pharmacien/approvisionnements');
  }

  /** Les horaires de l'officine, avec l'etat d'ouverture du moment. */
  getHoraires(): Observable<ApiResponse<HorairesOfficineView>> {
    return this.api.get<ApiResponse<HorairesOfficineView>>('/pharmacien/horaires');
  }

  /** Reserve au titulaire : le public s'en sert pour se deplacer. */
  definirHoraires(dto: DefinirHorairesDto): Observable<ApiResponse<HorairesOfficineView>> {
    return this.api.put<ApiResponse<HorairesOfficineView>>('/pharmacien/horaires', dto);
  }

  /** A2 : les gardes de l'officine. L'equipe lit ; le titulaire declare. */
  getGardes(): Observable<ApiResponse<MesGardesView>> {
    return this.api.get<ApiResponse<MesGardesView>>('/pharmacien/gardes');
  }

  declarerGarde(dto: DeclarerGardeDto): Observable<ApiResponse<GardePharmacieView>> {
    return this.api.post<ApiResponse<GardePharmacieView>>('/pharmacien/gardes', dto);
  }

  modifierGarde(id: string, dto: DeclarerGardeDto): Observable<ApiResponse<GardePharmacieView>> {
    return this.api.put<ApiResponse<GardePharmacieView>>(`/pharmacien/gardes/${encodeURIComponent(id)}`, dto);
  }

  supprimerGarde(id: string): Observable<ApiResponse<unknown>> {
    return this.api.delete<ApiResponse<unknown>>(`/pharmacien/gardes/${encodeURIComponent(id)}`);
  }

  finirGarde(id: string, motif: string): Observable<ApiResponse<GardePharmacieView>> {
    return this.api.post<ApiResponse<GardePharmacieView>>(`/pharmacien/gardes/${encodeURIComponent(id)}/finir`, { motif });
  }

  /** La position de l'officine sur la carte, et de quoi se reperer. */
  getPosition(): Observable<ApiResponse<PositionOfficineView>> {
    return this.api.get<ApiResponse<PositionOfficineView>>('/pharmacien/position');
  }

  /** Reserve au titulaire : ce marqueur envoie des gens a une adresse. */
  definirPosition(dto: DefinirPositionDto): Observable<ApiResponse<PositionOfficineView>> {
    return this.api.put<ApiResponse<PositionOfficineView>>('/pharmacien/position', dto);
  }

  /** Les lots qui approchent de leur date, ou l'ont depassee. */
  getPeremptions(jours?: number): Observable<ApiResponse<PeremptionProcheView[]>> {
    return this.api.get<ApiResponse<PeremptionProcheView[]>>(
      '/pharmacien/peremptions', jours ? { jours: String(jours) } : undefined);
  }

  /** Les lots d'un produit, du plus proche de sa peremption au plus lointain. */
  getLots(idMedicament: string): Observable<ApiResponse<LotStockView[]>> {
    return this.api.get<ApiResponse<LotStockView[]>>(`/pharmacien/medicaments/${idMedicament}/lots`);
  }

  // ── Vente au comptoir et tableau de bord (addendum, points 1.1 et 1.2) ──

  /** Enregistre une vente. Payee sur place : il n'y a pas d'etat intermediaire. */
  enregistrerVente(dto: CreerVenteDto): Observable<ApiResponse<VenteComptoirView>> {
    return this.api.post<ApiResponse<VenteComptoirView>>('/pharmacien/ventes', dto);
  }

  /**
   * Où en est le paiement du client ?
   *
   * Le serveur interroge la passerelle au passage : le pharmacien a le client
   * devant lui et ne peut pas attendre un rappel qui peut ne jamais arriver.
   */
  rafraichirPaiement(idVente: string): Observable<ApiResponse<VenteComptoirView>> {
    return this.api.get<ApiResponse<VenteComptoirView>>(`/pharmacien/ventes/${idVente}/paiement`);
  }

  getVentes(limite?: number): Observable<ApiResponse<VenteComptoirView[]>> {
    return this.api.get<ApiResponse<VenteComptoirView[]>>(
      '/pharmacien/ventes', limite ? { limite: String(limite) } : undefined);
  }

  getSessionCaisse(): Observable<ApiResponse<SessionCaisseView | null>> {
    return this.api.get<ApiResponse<SessionCaisseView | null>>('/pharmacien/caisse/session');
  }

  ouvrirSessionCaisse(montantOuvertureGnf: number): Observable<ApiResponse<SessionCaisseView>> {
    return this.api.post<ApiResponse<SessionCaisseView>>('/pharmacien/caisse/sessions', { montantOuvertureGnf });
  }

  cloturerSessionCaisse(
    id: string,
    dto: { montantCompteGnf: number; motifEcart?: string },
  ): Observable<ApiResponse<SessionCaisseView>> {
    return this.api.post<ApiResponse<SessionCaisseView>>(`/pharmacien/caisse/sessions/${id}/cloturer`, dto);
  }

  /** `date` (AAAA-MM-JJ) : la periode qui contient ce jour ; sans elle, la periode en cours. */
  getRapportCaisse(periode: PeriodeFinances, date?: string): Observable<ApiResponse<RapportCaisseView>> {
    return this.api.get<ApiResponse<RapportCaisseView>>('/pharmacien/caisse/rapport', date ? { periode, date } : { periode });
  }

  /**
   * Annule une erreur de saisie et remet les lots en stock. Ce n'est pas un
   * retour client : EF-07-11 l'interdit.
   */
  /** EF-08-07 : enregistrer un remboursement fait a la main, total ou partiel. */
  rembourserVente(idVente: string, dto: RembourserVenteDto): Observable<ApiResponse<VenteComptoirView>> {
    return this.api.post<ApiResponse<VenteComptoirView>>(`/pharmacien/ventes/${idVente}/rembourser`, dto);
  }

  annulerVente(idVente: string, dto: AnnulerVenteDto): Observable<ApiResponse<VenteComptoirView>> {
    return this.api.post<ApiResponse<VenteComptoirView>>(`/pharmacien/ventes/${idVente}/annuler`, dto);
  }

  // --- P6 / EF-07 : l'appel aux pharmacies du quartier ------------------

  /** La file du comptoir : les appels du quartier, et ce qu'on a pris. */
  commandesDeLaPharmacie(): Observable<ApiResponse<CommandeView[]>> {
    return this.api.get<ApiResponse<CommandeView[]>>('/commandes/pharmacie');
  }

  /**
   * Répondre à un appel.
   *
   * `true` tente de prendre la commande : l'attribution est atomique côté
   * serveur, un seul gagnant. Un 409 veut dire qu'une autre officine a été
   * plus rapide — ce n'est pas une panne.
   */
  repondreDisponibilite(idCommande: string, aTousLesProduits: boolean): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(
      `/commandes/${idCommande}/disponibilite`, { aTousLesProduits });
  }

  /**
   * Proposer de servir une partie : les lignes d'ordonnance que l'officine
   * peut remettre. La commande lui est reservee le temps que le patient
   * choisisse (deux heures).
   */
  proposerPrisePartielle(idCommande: string, lignes: string[]): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/proposition-partielle`, { lignes });
  }

  /** Rendre une commande prise par erreur : le verrou se rouvre. */
  retirerPriseEnCharge(idCommande: string, motif: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/retirer`, { motif });
  }

  // --- P6 / EF-07-02 : du panier chiffré à la remise ---------------------
  //
  // Chaque geste a son appel, et un seul. Le serveur refuse tout passage
  // qu'il n'attend pas — c'est un 409, pas une panne : quelqu'un est passé
  // avant, ou l'écran a une version périmée de la commande.

  /**
   * Chiffrer le panier aux prix de l'officine.
   *
   * Aucun montant n'est envoyé : les prix sont lus du stock côté serveur,
   * à la règle du comptoir (référence + marge). Un prix qui vient du
   * navigateur est un prix qu'on peut changer.
   */
  chiffrerCommande(idCommande: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/chiffrer`, {});
  }

  /** L'officine commence à préparer le sachet. */
  preparerCommande(idCommande: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/preparer`, {});
  }

  /** Le sachet est prêt. C'est le mode choisi par le patient qui décide de la suite. */
  commandePrete(idCommande: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/prete`, {});
  }

  /** Remettre les produits — au patient, ou au livreur. */
  remettreCommande(idCommande: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/remettre`, {});
  }

  /**
   * Encaisser le panier au comptoir.
   *
   * Les especes ne passent par aucune passerelle. La reference est le numero
   * de recu, ce qui permet de rapprocher la caisse plus tard.
   */
  encaisserCommande(idCommande: string, referenceOperateur: string): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>(
      `/commandes/${idCommande}/encaisser`, { referenceOperateur });
  }

  /** Annuler, avec un motif. Le remboursement, lui, se fait au comptoir. */
  annulerCommande(idCommande: string, motif: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/annuler`, { motif });
  }

  getTableauDeBord(): Observable<ApiResponse<TableauDeBordOfficineView>> {
    return this.api.get<ApiResponse<TableauDeBordOfficineView>>('/pharmacien/tableau-de-bord');
  }

  // ── Assurance et tiers payant (EF-09, addendum point 5) ──────────────

  /**
   * Controle sur la carte d'assurance scannee : seule la couverture de ce
   * beneficiaire est recherchee. La reponse est enregistree cote API, refus
   * compris : c'est elle qui justifiera le tiers payant.
   */
  verifierCarteAssurance(jetonCarte: string): Observable<ApiResponse<CarteAssuranceVerifieeView>> {
    return this.api.post<ApiResponse<CarteAssuranceVerifieeView>>('/assurance/cartes/verifier', { jetonCarte });
  }

  /** La photo de la carte verifiee, a comparer a la personne au comptoir. */
  photoCarteAssurance(jetonCarte: string): Observable<Blob> {
    return this.api.postBlob('/assurance/cartes/photo', { jetonCarte });
  }

  /**
   * Chiffre la prise en charge **sans rien enregistrer**, pour la montrer
   * avant le paiement : un reste a charge sans explication se conteste au
   * comptoir.
   */
  simulerPriseEnCharge(
    jetonCarteAssurance: string,
    lignes: { idMedicament: string; libelle: string; categorie: CategorieProduit; montantGnf: number }[],
    montantNetGnf: number
  ): Observable<ApiResponse<PriseEnChargeView>> {
    return this.api.post<ApiResponse<PriseEnChargeView>>('/assurance/simulation', {
      jetonCarteAssurance, lignes, montantNetGnf,
    });
  }

  getAgents(): Observable<ApiResponse<unknown[]>> {
    return this.api.get<ApiResponse<unknown[]>>('/pharmacien/agents');
  }

  createAgent(payload: Record<string, unknown>): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>('/pharmacien/agents', payload);
  }

  // ── Seuils du stock (lot B des parametres, 2026-12-15) ─────────
  seuilsStock(): Observable<ApiResponse<SeuilsStockView>> {
    return this.api.get<ApiResponse<SeuilsStockView>>('/pharmacien/seuils');
  }

  enregistrerSeuilsStock(dto: SeuilsStockDto): Observable<ApiResponse<SeuilsStockView>> {
    return this.api.put<ApiResponse<SeuilsStockView>>('/pharmacien/seuils', dto);
  }

  // ── Equipes de jour et de nuit (2026-12-05) ──────────────────
  equipesOfficine(): Observable<ApiResponse<EquipesOfficineView>> {
    return this.api.get<ApiResponse<EquipesOfficineView>>('/pharmacien/equipes');
  }

  enregistrerEquipesOfficine(dto: EquipesSoinsDto): Observable<ApiResponse<EquipesOfficineView>> {
    return this.api.put<ApiResponse<EquipesOfficineView>>('/pharmacien/equipes', dto);
  }

  /** null : l'agent travaille dans les deux equipes. */
  definirEquipeAgent(idAgent: string, equipe: EquipeSoins | null): Observable<ApiResponse<unknown>> {
    return this.api.put<ApiResponse<unknown>>(`/pharmacien/agents/${idAgent}/equipe`, { equipe });
  }
}
