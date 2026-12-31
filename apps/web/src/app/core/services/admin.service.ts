// core/services/admin.service.ts
import { Injectable, inject } from '@angular/core';
import { HttpResponse } from '@angular/common/http';
import type {
  EtatCatalogueView, ProduitPrescriptionDistanceView, RapportImportView,
  AccepterDemandeProduitDto, DemandeProduitView, StatutDemandeProduit,
  AccepterDemandeNomDto, DemandeNomView, RenommerStructureDto, StatutDemandeNom,
  AnomalieView, AudienceView, ChiffresPlateformeView, CompteView, FiltreMessagesContact, MessageContactView, ModifierMessageContactDto, PageMessagesContactView, RapprochementJourView, RapprochementsView, RemboursementSeanceView, StatutRemboursementSeance, EnvoiSortantView, FiltreEnvoisDto, PageEnvoisView, CorrigerNomCompteDto, DemandeRgpdView, FileDemandesView, FiltreJournalDto,
  PageJournalView, PeriodeFinances, Role, SeuilsAnomalies,
  FiltreAlertesDto, FiltreConnexionsDto, PageAlertesView, PageConnexionsView, StatutDemandeRgpd, SuppressionCompteView, SuppressionStructureView, SuspensionView,
  TypeDemandeRgpd,
} from '@baobaoheath/shared-types';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { UtilisateurAdmin, DashboardStatsGlobal } from '../models/admin.model';
import type {
  ActivitePharmacieView,
  AssureurView,
  CatalogueAssureursView,
  CreerAssuranceDto,
  CreationAssuranceView,
  CreerRegleCouvertureDto,
  CreationStructureView,
  DemandePharmacieHospitaliereDto,
  DemandePharmacieView,
  DepotDemandeView,
  IdentitePlateformeView,
  ParametresSystemeView,
  SecuriteConnexionView,
  ModifierSecuriteConnexionDto,
  ParametresVisuelsView,
  PublierTexteSiteDto,
  TexteSiteVersionView,
  EmplacementVisuel,
  DecrireVisuelDto,
  DossierAgrementView,
  EquipesOfficineView,
  PharmacieRattacheeView,
  StructureAdminView,
  StructureConseilleeView,
  StructurePubliqueView,
  StructureRefView,
  TypePieceAgrement,
  UpdateParametresSystemeDto,
} from '@baobaoheath/shared-types';
import { ApiResponse, PaginatedData } from '../models/api.model';

@Injectable({ providedIn: 'root' })
export class AdminService {
  private api = inject(ApiService);

  getDashboardStats(): Observable<ApiResponse<DashboardStatsGlobal>> {
    return this.api.get<ApiResponse<DashboardStatsGlobal>>('/admin-structure/stats');
  }

  getUtilisateurs(page = 1, limit = 20): Observable<ApiResponse<PaginatedData<UtilisateurAdmin>>> {
    return this.api.get<ApiResponse<PaginatedData<UtilisateurAdmin>>>('/admin-structure/agents', {
      page: page.toString(),
      limit: limit.toString()
    });
  }

  createUtilisateur(payload: Record<string, unknown>): Observable<ApiResponse<UtilisateurAdmin>> {
    return this.api.post<ApiResponse<UtilisateurAdmin>>('/admin-structure/agents', payload);
  }

  getStructures(page = 1, limit = 50): Observable<ApiResponse<PaginatedData<StructureAdminView>>> {
    return this.api.get<ApiResponse<PaginatedData<StructureAdminView>>>('/admin-structure/structures', {
      page: page.toString(),
      limit: limit.toString()
    });
  }

  /**
   * Creer une structure, avec son dossier reglementaire si elle en doit un.
   *
   * **Deux corps possibles, et c'est voulu.** Sans piece, on poste du JSON
   * ordinaire : une structure publique n'a rien a produire, et l'exiger aurait
   * casse la creation des postes et centres de sante. Avec des pieces, le
   * corps devient `multipart/form-data` — et comme un corps multipart ne porte
   * que des chaines plates, l'objet (avec son `admin` imbrique) voyage dans un
   * champ `donnees` au format JSON, que le serveur remet a sa place.
   */
  createStructure(
    payload: Record<string, unknown>,
    pieces: Partial<Record<TypePieceAgrement, File>> = {},
  ): Observable<ApiResponse<CreationStructureView>> {
    const corps = this.corpsAvecPieces(payload, pieces);
    return this.api.post<ApiResponse<CreationStructureView>>('/admin-structure/structures', corps);
  }

  createPharmacie(
    payload: Record<string, unknown>,
    pieces: Partial<Record<TypePieceAgrement, File>> = {},
  ): Observable<ApiResponse<unknown>> {
    const corps = this.corpsAvecPieces(payload, pieces);
    return this.api.post<ApiResponse<unknown>>('/admin-structure/pharmacies', corps);
  }

  /**
   * Le corps a envoyer : JSON tant qu'il n'y a pas de piece, multipart sinon.
   *
   * Angular laisse le navigateur poser `Content-Type` et sa frontiere des que
   * le corps est un `FormData` : il ne faut surtout pas le fixer a la main.
   */
  private corpsAvecPieces(
    payload: Record<string, unknown>,
    pieces: Partial<Record<TypePieceAgrement, File>>,
  ): unknown {
    const entrees = Object.entries(pieces).filter(([, f]) => f instanceof File) as [string, File][];
    if (entrees.length === 0) return payload;

    const corps = new FormData();
    corps.append('donnees', JSON.stringify(payload));
    // Le nom du champ est le type de piece : c'est ainsi que le serveur le
    // reconnait, et il le valide contre son enum avant de s'en servir.
    for (const [type, fichier] of entrees) corps.append(type, fichier, fichier.name);
    return corps;
  }

  /** L'etat du dossier : ce qui est depose, ce qui manque. */
  dossierStructure(id: string): Observable<ApiResponse<DossierAgrementView>> {
    return this.api.get<ApiResponse<DossierAgrementView>>(`/admin-structure/structures/${id}/dossier`);
  }

  /**
   * Deposer ou remplacer des pieces sur une structure deja creee.
   *
   * Deux usages : completer le dossier d'une structure anterieure a la regle,
   * et **remplacer un agrement renouvele**.
   */
  deposerPieces(
    id: string,
    pieces: Partial<Record<TypePieceAgrement, File>>,
    libelles: Partial<Record<TypePieceAgrement, string>> = {},
  ): Observable<ApiResponse<DossierAgrementView>> {
    const corps = new FormData();
    for (const [type, fichier] of Object.entries(pieces)) {
      if (fichier instanceof File) corps.append(type, fichier, fichier.name);
    }
    for (const [type, libelle] of Object.entries(libelles)) {
      if (libelle) corps.append(type, libelle);
    }
    return this.api.post<ApiResponse<DossierAgrementView>>(`/admin-structure/structures/${id}/pieces`, corps);
  }

  /**
   * Le contenu d'une piece.
   *
   * Par `getBlob` et non par un simple lien : le fichier vit dans le stockage
   * prive, derriere une route authentifiee. Une URL posee dans un `href`
   * n'emporterait pas forcement le cookie, l'API ne partageant pas toujours
   * l'origine du front.
   */
  piece(id: string): Observable<Blob> {
    return this.api.getBlob(`/admin-structure/pieces/${id}`);
  }

  getPharmaciesHospitalieres(): Observable<ApiResponse<StructureAdminView[]>> {
    return this.api.get<ApiResponse<StructureAdminView[]>>('/admin-structure/pharmacies');
  }

  /**
   * L'administrateur d'un hopital ne cree plus sa pharmacie : il la demande.
   * L'administration de la plateforme la valide, et c'est alors que naissent
   * la pharmacie et le compte de son titulaire.
   */
  demanderPharmacieHospitaliere(dto: DemandePharmacieHospitaliereDto): Observable<ApiResponse<DepotDemandeView>> {
    return this.api.post<ApiResponse<DepotDemandeView>>('/admin-structure/pharmacies/demandes', dto);
  }

  getDemandesPharmacie(): Observable<ApiResponse<DemandePharmacieView[]>> {
    return this.api.get<ApiResponse<DemandePharmacieView[]>>('/admin-structure/pharmacies/demandes');
  }

  /** Les heures des equipes d'une pharmacie de la clinique (2026-12-05), en lecture : son titulaire les fixe. */
  equipesPharmacie(idPharmacie: string): Observable<ApiResponse<EquipesOfficineView>> {
    return this.api.get<ApiResponse<EquipesOfficineView>>(`/admin-structure/pharmacies/${idPharmacie}/equipes`);
  }

  /** Les pharmacies rattachees, pour le directeur ou la delegation Finances (2026-12-13). */
  pharmaciesSuivies(): Observable<ApiResponse<PharmacieRattacheeView[]>> {
    return this.api.get<ApiResponse<PharmacieRattacheeView[]>>('/admin-structure/finances/pharmacies');
  }

  /** L'activite d'une pharmacie de la clinique : des totaux, en lecture seule (2026-12-05). */
  activitePharmacie(idPharmacie: string, periode: PeriodeFinances): Observable<ApiResponse<ActivitePharmacieView>> {
    return this.api.get<ApiResponse<ActivitePharmacieView>>(`/admin-structure/pharmacies/${idPharmacie}/activite`, { periode });
  }

  deleteStructure(id: string): Observable<ApiResponse<void>> {
    return this.api.delete<ApiResponse<void>>(`/admin-structure/structures/${id}`);
  }

  /**
   * Accorder ou retirer le partenariat d'une structure.
   *
   * L'etat vise est envoye explicitement, jamais une bascule : deux
   * administrateurs devant la meme liste n'inverseraient pas le meme etat.
   */
  definirPartenariat(id: string, estPartenaire: boolean): Observable<ApiResponse<StructureAdminView>> {
    return this.api.put<ApiResponse<StructureAdminView>>(
      `/admin-structure/structures/${id}/partenariat`,
      { estPartenaire },
    );
  }

  updateStructure(id: string, payload: Record<string, unknown>): Observable<ApiResponse<StructureAdminView>> {
    return this.api.put<ApiResponse<StructureAdminView>>(`/admin-structure/structures/${id}`, payload);
  }

  getPublicStructures(): Observable<ApiResponse<StructurePubliqueView[]>> {
    return this.api.get<ApiResponse<StructurePubliqueView[]>>('/admin-structure/structures/publiques');
  }

  // ── Le carnet d'adresses de l'etablissement ───────────────────────
  //
  // **Ce n'est pas un contrat.** Le conseille n'a rien a accepter : la
  // plateforme autorise deja d'adresser une demande a n'importe quel
  // laboratoire. La declaration met en tete de liste chez les medecins de
  // l'etablissement, elle ne donne aucun droit.
  conseillees(): Observable<ApiResponse<StructureConseilleeView[]>> {
    return this.api.get<ApiResponse<StructureConseilleeView[]>>('/admin-structure/conseillees');
  }

  /** Soi-meme et les deja-conseillees en sont retires, cote serveur. */
  candidatsConseil(): Observable<ApiResponse<StructureRefView[]>> {
    return this.api.get<ApiResponse<StructureRefView[]>>('/admin-structure/conseillees/candidats');
  }

  conseiller(idStructureConseillee: string): Observable<ApiResponse<StructureConseilleeView>> {
    return this.api.post<ApiResponse<StructureConseilleeView>>('/admin-structure/conseillees', { idStructureConseillee });
  }

  retirerConseil(id: string): Observable<ApiResponse<void>> {
    return this.api.delete<ApiResponse<void>>(`/admin-structure/conseillees/${id}`);
  }

  // Parametres globaux (SUPER_ADMIN)
  // --- Assurance et tiers payant (EF-09, addendum point 5) --------------
  //
  // Tant que les echanges automatiques avec les assureurs ne sont pas
  // conventionnes (EF-09-02), c'est l'administration nationale qui saisit les
  // assureurs, leurs regles et les polices.

  getAssureurs(): Observable<ApiResponse<AssureurView[]>> {
    return this.api.get<ApiResponse<AssureurView[]>>('/assurance/assureurs');
  }

  getAssureursCatalogue(): Observable<ApiResponse<CatalogueAssureursView>> {
    return this.api.get<ApiResponse<CatalogueAssureursView>>('/assurance/assureurs/catalogue');
  }

  activerConventionAssureur(idAssureur: string): Observable<ApiResponse<void>> {
    return this.api.post<ApiResponse<void>>(`/assurance/assureurs/${idAssureur}/convention`, {});
  }

  retirerConventionAssureur(idAssureur: string): Observable<ApiResponse<void>> {
    return this.api.delete<ApiResponse<void>>(`/assurance/assureurs/${idAssureur}/convention`);
  }

  /**
   * Creer une compagnie d'assurance en une fois : structure, dossier,
   * compagnie et compte du responsable. Multipart des que l'agrement est joint.
   */
  creerAssurance(
    payload: CreerAssuranceDto,
    pieces: Partial<Record<TypePieceAgrement, File>> = {},
  ): Observable<ApiResponse<CreationAssuranceView>> {
    const corps = this.corpsAvecPieces(payload as unknown as Record<string, unknown>, pieces);
    return this.api.post<ApiResponse<CreationAssuranceView>>('/assurance/compagnies', corps);
  }

  getParametres(): Observable<ApiResponse<ParametresSystemeView>> {
    return this.api.get<ApiResponse<ParametresSystemeView>>('/admin-structure/parametres');
  }

  updateParametres(payload: UpdateParametresSystemeDto): Observable<ApiResponse<ParametresSystemeView>> {
    return this.api.put<ApiResponse<ParametresSystemeView>>('/admin-structure/parametres', payload);
  }

  /** 2026-12-28 : le code d'application des admins de structure (super admin seul). */
  getSecuriteConnexion(): Observable<ApiResponse<SecuriteConnexionView>> {
    return this.api.get<ApiResponse<SecuriteConnexionView>>('/admin-structure/securite-connexion');
  }

  modifierSecuriteConnexion(dto: ModifierSecuriteConnexionDto): Observable<ApiResponse<SecuriteConnexionView>> {
    return this.api.put<ApiResponse<SecuriteConnexionView>>('/admin-structure/securite-connexion', dto);
  }

  /** Televerse le logo de la plateforme (Parametres > Identite) ; renvoie l'identite a jour. */
  uploadLogo(fichier: File): Observable<ApiResponse<IdentitePlateformeView>> {
    const formData = new FormData();
    formData.append('logo', fichier);
    return this.api.post<ApiResponse<IdentitePlateformeView>>('/admin-structure/parametres/logo', formData);
  }

  // ── Les images des pages publiques (Parametres > Images) ──────────
  /** Remplacer l'image d'un emplacement ; renvoie toutes les images a jour. */
  remplacerVisuel(emplacement: EmplacementVisuel, fichier: File): Observable<ApiResponse<ParametresVisuelsView>> {
    const formData = new FormData();
    formData.append('image', fichier);
    return this.api.post<ApiResponse<ParametresVisuelsView>>(`/admin-structure/parametres/visuels/${emplacement}`, formData);
  }

  /** Decrire l'image, pour qui ne la voit pas. */
  decrireVisuel(emplacement: EmplacementVisuel, description: string): Observable<ApiResponse<ParametresVisuelsView>> {
    return this.api.put<ApiResponse<ParametresVisuelsView>>(
      `/admin-structure/parametres/visuels/${emplacement}/description`, { description } satisfies DecrireVisuelDto,
    );
  }

  // ── Les textes des ecrans (2026-12-12), le super-admin seul ──────
  /** La version en service de chaque texte deja change. */
  textesSite(): Observable<ApiResponse<TexteSiteVersionView[]>> {
    return this.api.get<ApiResponse<TexteSiteVersionView[]>>('/admin-structure/textes-site');
  }

  /** Toutes les versions d'un texte dans une langue, la plus recente d'abord. */
  historiqueTexteSite(cle: string, langue: 'fr' | 'en'): Observable<ApiResponse<TexteSiteVersionView[]>> {
    return this.api.get<ApiResponse<TexteSiteVersionView[]>>('/admin-structure/textes-site/historique', { cle, langue });
  }

  /** Publier un texte ; `valeur: null` remet le texte d'origine. */
  publierTexteSite(dto: PublierTexteSiteDto): Observable<ApiResponse<TexteSiteVersionView>> {
    return this.api.put<ApiResponse<TexteSiteVersionView>>('/admin-structure/textes-site', dto);
  }

  /** Revenir a l'image d'origine. */
  retablirVisuel(emplacement: EmplacementVisuel): Observable<ApiResponse<ParametresVisuelsView>> {
    return this.api.delete<ApiResponse<ParametresVisuelsView>>(`/admin-structure/parametres/visuels/${emplacement}`);
  }

  // Analytics
  /** La plateforme en chiffres : rien que des nombres (2026-12-07). */
  getChiffresPlateforme(): Observable<ApiResponse<ChiffresPlateformeView>> {
    return this.api.get<ApiResponse<ChiffresPlateformeView>>('/analytics/plateforme');
  }

  /** Les visites de la plateforme : des nombres par jour (2026-12-07). */
  getAudience(): Observable<ApiResponse<AudienceView>> {
    return this.api.get<ApiResponse<AudienceView>>('/analytics/audience');
  }

  getAnalyticsDashboard(params?: { prefecture?: string }): Observable<ApiResponse<unknown>> {
    const queryParams: Record<string, string> = {};
    if (params?.prefecture) queryParams['prefecture'] = params.prefecture;
    return this.api.get<ApiResponse<unknown>>('/analytics/dashboard', queryParams);
  }

  getAnalyticsHeatmap(): Observable<ApiResponse<unknown[]>> {
    return this.api.get<ApiResponse<unknown[]>>('/analytics/heatmap');
  }

  getAnalyticsAlertes(): Observable<ApiResponse<unknown[]>> {
    return this.api.get<ApiResponse<unknown[]>>('/analytics/alertes');
  }

  getAnalyticsTendances(): Observable<ApiResponse<unknown[]>> {
    return this.api.get<ApiResponse<unknown[]>>('/analytics/tendances');
  }

  getAnalyticsCouverture(): Observable<ApiResponse<unknown[]>> {
    return this.api.get<ApiResponse<unknown[]>>('/analytics/vaccinations/couverture');
  }

  /**
   * Le CSV de l'export agrege, en fichier : la reponse est du texte, pas du
   * JSON, et le nom du fichier vient du serveur.
   */
  exporterAnalyticsCsv(periode: string): Observable<HttpResponse<Blob>> {
    return this.api.getFichier('/analytics/export', { format: 'CSV', periode });
  }

  exportAnalytics(format: string, periode: string): Observable<unknown> {
    return this.api.get<unknown>('/analytics/export', { format, periode });
  }

  // --- Journal d audit (EF-12-05) --------------------------------------
  //
  // Les criteres partent en chaine de requete et le schema cote API est
  // `.strict()` : un critere vide ne doit donc pas etre envoye, sinon il est
  // refuse en 400. On ne transmet que ce qui est renseigne.

  /** La boite des messages du formulaire de contact de la page d'accueil. */
  messagesContact(filtre: FiltreMessagesContact, page = 1): Observable<ApiResponse<PageMessagesContactView>> {
    return this.api.get<ApiResponse<PageMessagesContactView>>('/contact/messages', { filtre, page: String(page) });
  }

  /** Ouvrir un message le marque lu cote serveur. */
  lireMessageContact(id: string): Observable<ApiResponse<MessageContactView>> {
    return this.api.get<ApiResponse<MessageContactView>>(`/contact/messages/${encodeURIComponent(id)}`);
  }

  modifierMessageContact(id: string, dto: ModifierMessageContactDto): Observable<ApiResponse<MessageContactView>> {
    return this.api.patch<ApiResponse<MessageContactView>>(`/contact/messages/${encodeURIComponent(id)}`, dto);
  }

  /** Les demandes d'ajout au catalogue venues des pharmacies. */
  demandesProduit(statut: StatutDemandeProduit): Observable<ApiResponse<DemandeProduitView[]>> {
    return this.api.get<ApiResponse<DemandeProduitView[]>>('/demandes-produits', { statut });
  }

  /** Ajoute le produit au catalogue national, ou rattache la demande a un produit deja la. */
  accepterDemandeProduit(id: string, dto: AccepterDemandeProduitDto): Observable<ApiResponse<DemandeProduitView>> {
    return this.api.post<ApiResponse<DemandeProduitView>>(`/demandes-produits/${encodeURIComponent(id)}/accepter`, dto);
  }

  refuserDemandeProduit(id: string, motif: string): Observable<ApiResponse<DemandeProduitView>> {
    return this.api.post<ApiResponse<DemandeProduitView>>(`/demandes-produits/${encodeURIComponent(id)}/refuser`, { motif });
  }

  /** Les demandes de changement de nom des structures (toutes si pas de statut). */
  demandesNom(statut?: StatutDemandeNom): Observable<ApiResponse<DemandeNomView[]>> {
    return this.api.get<ApiResponse<DemandeNomView[]>>('/demandes-nom', statut ? { statut } : {});
  }

  nombreDemandesNom(): Observable<ApiResponse<{ nombre: number }>> {
    return this.api.get<ApiResponse<{ nombre: number }>>('/demandes-nom/en-attente');
  }

  /** Valide la demande, avec le nom corrige au besoin. */
  accepterDemandeNom(id: string, dto: AccepterDemandeNomDto): Observable<ApiResponse<DemandeNomView>> {
    return this.api.post<ApiResponse<DemandeNomView>>(`/demandes-nom/${encodeURIComponent(id)}/accepter`, dto);
  }

  refuserDemandeNom(id: string, motif: string): Observable<ApiResponse<DemandeNomView>> {
    return this.api.post<ApiResponse<DemandeNomView>>(`/demandes-nom/${encodeURIComponent(id)}/refuser`, { motif });
  }

  /** Le super admin renomme lui-meme une structure, avec objectif et explication. */
  renommerStructure(id: string, dto: RenommerStructureDto): Observable<ApiResponse<DemandeNomView>> {
    return this.api.post<ApiResponse<DemandeNomView>>(`/admin-structure/structures/${encodeURIComponent(id)}/nom`, dto);
  }

  /** L'etat du catalogue national des medicaments. */
  etatCatalogue(): Observable<ApiResponse<EtatCatalogueView>> {
    return this.api.get<ApiResponse<EtatCatalogueView>>('/referentiels/medicaments/etat');
  }

  /** Import du registre : `simulation` verifie tout sans rien ecrire. */
  importerCatalogue(contenu: string, simulation: boolean): Observable<ApiResponse<RapportImportView>> {
    return this.api.post<ApiResponse<RapportImportView>>('/referentiels/medicaments/import', { contenu, simulation });
  }

  /** Lot T5 : la liste nationale des interdits a distance, et les produits reglementes. */
  interditsADistance(): Observable<ApiResponse<ProduitPrescriptionDistanceView[]>> {
    return this.api.get<ApiResponse<ProduitPrescriptionDistanceView[]>>('/referentiels/medicaments/interdits-distance');
  }

  /** Lot T5 : chercher un produit du catalogue national. */
  rechercherProduitsDistance(q: string): Observable<ApiResponse<ProduitPrescriptionDistanceView[]>> {
    return this.api.get<ApiResponse<ProduitPrescriptionDistanceView[]>>('/referentiels/medicaments/prescription-distance', { q });
  }

  interdireADistance(idMedicament: string, motif: string): Observable<ApiResponse<ProduitPrescriptionDistanceView>> {
    return this.api.post<ApiResponse<ProduitPrescriptionDistanceView>>(`/referentiels/medicaments/${encodeURIComponent(idMedicament)}/interdit-distance`, { motif });
  }

  retirerInterditADistance(idMedicament: string, motif: string): Observable<ApiResponse<ProduitPrescriptionDistanceView>> {
    return this.api.post<ApiResponse<ProduitPrescriptionDistanceView>>(`/referentiels/medicaments/${encodeURIComponent(idMedicament)}/interdit-distance/retirer`, { motif });
  }

  /** Lot T5 : cocher ou decocher « reglemente », toujours avec un motif. */
  definirReglemente(idMedicament: string, reglemente: boolean, motif: string): Observable<ApiResponse<ProduitPrescriptionDistanceView>> {
    return this.api.put<ApiResponse<ProduitPrescriptionDistanceView>>(`/referentiels/medicaments/${encodeURIComponent(idMedicament)}/reglemente`, { reglemente, motif });
  }

  rechercherJournal(filtres: FiltreJournalDto): Observable<ApiResponse<PageJournalView>> {
    return this.api.get<ApiResponse<PageJournalView>>('/journal', enParametres(filtres));
  }

  /** P9 : le registre des SMS et courriels sortis, et de ceux en panne. */
  envois(filtres: FiltreEnvoisDto): Observable<ApiResponse<PageEnvoisView>> {
    return this.api.get<ApiResponse<PageEnvoisView>>('/envois', enParametres(filtres));
  }

  // ── Le rapprochement des paiements (EF-08-08, 2026-11-29) ──────────
  rapprochements(): Observable<ApiResponse<RapprochementsView>> {
    return this.api.get<ApiResponse<RapprochementsView>>('/rapprochement');
  }

  traiterEcartPaiement(id: string, note: string): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>(`/rapprochement/ecarts/${encodeURIComponent(id)}/traiter`, { note });
  }

  // ── Lot T6 : les remboursements des seances en ligne (compte de la plateforme) ──
  remboursementsSeance(statut: StatutRemboursementSeance): Observable<ApiResponse<RemboursementSeanceView[]>> {
    return this.api.get<ApiResponse<RemboursementSeanceView[]>>('/remboursements-seance', { statut });
  }

  marquerRemboursementFait(id: string, referenceRemboursement: string): Observable<ApiResponse<RemboursementSeanceView>> {
    return this.api.post<ApiResponse<RemboursementSeanceView>>(`/remboursements-seance/${encodeURIComponent(id)}/fait`, { referenceRemboursement });
  }

  relancerRapprochement(jour: string): Observable<ApiResponse<RapprochementJourView | null>> {
    return this.api.post<ApiResponse<RapprochementJourView | null>>(`/rapprochement/jours/${encodeURIComponent(jour)}/relancer`, {});
  }

  renvoyerEnvoi(id: string): Observable<ApiResponse<EnvoiSortantView>> {
    return this.api.post<ApiResponse<EnvoiSortantView>>(`/envois/${encodeURIComponent(id)}/renvoyer`, {});
  }

  /**
   * L export CSV, avec sa reponse entiere : le nom du fichier vient du
   * serveur (`Content-Disposition`), et non d un nom reconstruit ici.
   */
  exporterJournal(filtres: FiltreJournalDto): Observable<HttpResponse<Blob>> {
    return this.api.getFichier('/journal/export', enParametres(filtres));
  }

  // --- Suspension de compte (EF-12-01) ----------------------------------

  rechercherComptes(filtres: {
    q?: string; role?: Role; actifs?: boolean; supprimes?: boolean; page?: number; limit?: number;
  }): Observable<ApiResponse<{ comptes: CompteView[]; total: number; page: number; limit: number }>> {
    return this.api.get<ApiResponse<{ comptes: CompteView[]; total: number; page: number; limit: number }>>(
      '/comptes', enParametres(filtres)
    );
  }

  /**
   * Le motif est obligatoire cote API, et une contrainte SQL le refuse aussi :
   * l'ecran ne doit donc pas tenter d'envoyer une suspension sans explication.
   */
  suspendreCompte(id: string, motif: string): Observable<ApiResponse<SuspensionView>> {
    return this.api.post<ApiResponse<SuspensionView>>(`/comptes/${id}/suspendre`, { motif });
  }

  /**
   * Supprimer un compte : definitif. Ferme pour toujours, e-mail et telephone
   * liberes ; le titulaire et le responsable de sa structure sont prevenus.
   */
  supprimerCompte(id: string, motif: string): Observable<ApiResponse<SuppressionCompteView>> {
    return this.api.post<ApiResponse<SuppressionCompteView>>(`/comptes/${id}/suppression`, { motif });
  }

  /** S1d : telephone perdu ; super admin seul. */
  reinitialiserCodeApplication(id: string, motif: string): Observable<ApiResponse<void>> {
    return this.api.post<ApiResponse<void>>(`/comptes/${encodeURIComponent(id)}/code-application/reinitialiser`, { motif });
  }

  /** Supprimer une structure et chacun de ses comptes : definitif, contrairement a deleteStructure (une desactivation). */
  supprimerStructure(id: string, motif: string): Observable<ApiResponse<SuppressionStructureView>> {
    return this.api.post<ApiResponse<SuppressionStructureView>>(`/admin-structure/structures/${id}/suppression`, { motif });
  }

  reactiverCompte(id: string): Observable<ApiResponse<SuspensionView>> {
    return this.api.post<ApiResponse<SuspensionView>>(`/comptes/${id}/reactiver`, {});
  }

  /**
   * EF-01-08 : l'administrateur declare avoir confronte le numero au registre
   * de l'ordre. Sans cela, le compte ne s'active pas ; ensuite, le nom est fige.
   */
  verifierOrdre(id: string, numeroOrdre: string): Observable<ApiResponse<unknown>> {
    return this.api.post<ApiResponse<unknown>>(`/comptes/${id}/verifier-ordre`, { numeroOrdre });
  }

  /** Corriger le nom d'un compte professionnel, avec un motif garde au journal. */
  corrigerNomCompte(id: string, dto: CorrigerNomCompteDto): Observable<ApiResponse<CompteView>> {
    return this.api.post<ApiResponse<CompteView>>(`/comptes/${id}/corriger-nom`, dto);
  }

  // --- Anomalies d acces (EF-12-06) -------------------------------------

  // --- Demandes d exercice de droits (EF-12-09) -------------------------
  //
  // Rien ne s execute automatiquement : ces routes enregistrent une decision
  // humaine, et la reponse ecrite est obligatoire des que la demande est close.

  demandesRgpd(filtres: { statut?: StatutDemandeRgpd | 'OUVERTES'; type?: TypeDemandeRgpd }):
    Observable<ApiResponse<FileDemandesView>> {
    return this.api.get<ApiResponse<FileDemandesView>>('/demandes-rgpd', enParametres(filtres));
  }

  prendreEnChargeDemande(id: string): Observable<ApiResponse<DemandeRgpdView>> {
    return this.api.post<ApiResponse<DemandeRgpdView>>(`/demandes-rgpd/${id}/prendre-en-charge`, {});
  }

  repondreDemande(id: string, satisfaite: boolean, reponse: string):
    Observable<ApiResponse<DemandeRgpdView>> {
    return this.api.post<ApiResponse<DemandeRgpdView>>(`/demandes-rgpd/${id}/repondre`, { satisfaite, reponse });
  }

  /** S7c : l'historique des connexions, des echecs et des deconnexions. */
  rechercherConnexions(filtres: FiltreConnexionsDto): Observable<ApiResponse<PageConnexionsView>> {
    return this.api.get<ApiResponse<PageConnexionsView>>('/journal/connexions', enParametres(filtres));
  }

  /** S7c : l'historique des alertes de surveillance parties par e-mail. */
  listerAlertesSurveillance(filtres: FiltreAlertesDto): Observable<ApiResponse<PageAlertesView>> {
    return this.api.get<ApiResponse<PageAlertesView>>('/journal/alertes', enParametres(filtres));
  }

  /** S7a : une alerte d'essai, pour verifier que les alertes par e-mail arrivent (super administrateur). */
  envoyerAlerteEssai(): Observable<ApiResponse<{ nombreDestinataires: number }>> {
    return this.api.post<ApiResponse<{ nombreDestinataires: number }>>('/journal/alertes/essai', {});
  }

  anomalies(fenetreHeures?: number): Observable<
    ApiResponse<{ anomalies: AnomalieView[]; seuils: SeuilsAnomalies; depuis: string }>
  > {
    return this.api.get<ApiResponse<{ anomalies: AnomalieView[]; seuils: SeuilsAnomalies; depuis: string }>>(
      '/journal/anomalies', fenetreHeures ? { fenetreHeures: String(fenetreHeures) } : undefined
    );
  }
}

/** Les criteres renseignes, en chaines. Les vides sont ecartes. */
// Generique sur `object` et non `Record<string, unknown>` : une interface sans
// signature d index — ce que sont nos DTO — n est pas assignable au second.
function enParametres<T extends object>(filtres: T): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [cle, valeur] of Object.entries(filtres)) {
    if (valeur === undefined || valeur === null || valeur === '' || valeur === false) continue;
    params[cle] = String(valeur);
  }
  return params;
}
