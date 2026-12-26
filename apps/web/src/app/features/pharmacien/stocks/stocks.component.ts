// features/pharmacien/stocks/stocks.component.ts
import { Component, computed, inject, signal, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ListeRechercheComponent, OptionListe, normaliser } from '../../../shared/components/liste-recherche/liste-recherche.component';
import { CategorieProduitPipe } from '../../../shared/pipes/categorie-produit.pipe';
import { SeveriteVariantePipe } from '../../../shared/pipes/severite-variante.pipe';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { ColonneExport, ExportListeComponent } from '../../../shared/components/export-liste/export-liste.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { AuthService } from '../../../core/services/auth.service';
import { MatDialog } from '@angular/material/dialog';
import type { RayonOfficineView } from '@baobaoheath/shared-types';
import { RangementDialogComponent, RangementDialogData } from './rangement-dialog.component';
import { RayonsDialogComponent } from './rayons-dialog.component';
import { mouvementLisible, SensMouvement } from './mouvement-lisible';
import type {
  CategorieProduit,
  CreateProduitOfficineDto,
  HorodatageApi,
  MedicamentTarifeView,
  LotStockView,
  MouvementStockView,
  StockPharmacieView,
} from '@baobaoheath/shared-types';
import { QuantiteUnitePipe } from '../../../shared/pipes/quantite-unite.pipe';
import { codeScanne } from '../../../shared/utils/code-scanne';
import { QrScannerComponent } from '../../../shared/components/qr-scanner/qr-scanner.component';
import { ImportStockComponent } from './import-stock.component';
import { messageDErreur } from '../../../shared/utils/erreur-http';
import { ErreurChargementComponent } from '../../../shared/components/erreur-chargement/erreur-chargement.component';
import { ConfirmDialogComponent, ConfirmDialogData } from '../../../shared/components/confirm-dialog/confirm-dialog.component';

type FiltreEtat = 'TOUS' | 'CRITIQUE' | 'FAIBLE' | 'NORMAL' | 'PEREMPTION' | 'A_COMMANDER' | 'SANS_VENTE';
type ColonneTri = 'produit' | 'quantite' | 'ventes' | 'etat' | 'prix' | 'peremption';

/**
 * Moins de jours de ventes que cela en rayon : a commander. Le seuil d'alerte
 * fixe (10 par defaut pour tout produit) ne dit pas qu'un produit qui part a
 * 20 boites par jour sera vide demain (decision du 2026-11-22).
 */
export const COUVERTURE_MIN_JOURS = 15;

/**
 * Ce que la douchette a tape, s'il s'agit d'un code-barres : 6 a 14 chiffres
 * (EAN-8, UPC, EAN-13, GTIN-14), espaces retires. Un nom de produit reste une
 * recherche ordinaire.
 */
export function codeBarresDe(saisie: string): string | null {
  // Une douchette sur un clavier francais tape « &é"'( » : chiffres retablis.
  const code = codeScanne(saisie);
  return /^\d{6,14}$/.test(code) ? code : null;
}

/** L'ordre des categories dans la liste de choix : celui du catalogue. */
const ORDRE_CATEGORIES: CategorieProduit[] = [
  'MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE',
];

import { ActionsLotComponent } from './actions-lot/actions-lot.component';

@Component({
  selector: 'app-pharmacien-stocks',
  standalone: true,
  imports: [ActionsLotComponent, ListeRechercheComponent, QuantiteUnitePipe, 
    CategorieProduitPipe, SeveriteVariantePipe,
    MatFormFieldModule, MatInputModule, MatSelectModule,CommonModule, FormsModule, RouterLink, TranslatePipe, ExportListeComponent, QrScannerComponent, ImportStockComponent, ErreurChargementComponent],
  templateUrl: './stocks.component.html',
  styleUrl: './stocks.component.scss'
})
export class PharmacienStocksComponent implements OnInit {
  private pharmacienService = inject(PharmacienService);
  private authService = inject(AuthService);
  private i18n = inject(I18nService);
  private dialog = inject(MatDialog);
  protected Math = Math;

  stocks           = signal<StockPharmacieView[]>([]);
  medicaments      = signal<MedicamentTarifeView[]>([]);
  isLoading        = signal(true);
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  isSaving         = signal(false);
  searchQuery      = signal('');
  totalMedicaments = signal(0);
  stocksCritiques  = signal(0);
  stocksNormaux    = signal(0);
  showForm         = signal(false);
  showCatalogueLocal = signal(false);
  showProduitForm = signal(false);
  produitEnEdition = signal<string | null>(null);
  successMsg       = signal('');
  errorMsg         = signal('');
  inventaireStockId = signal<string | null>(null);
  inventaireLots = signal<Array<LotStockView & { quantiteComptee: number }>>([]);
  isLoadingLots = signal(false);
  mouvementsStock = signal<MouvementStockView[]>([]);
  isLoadingMouvements = signal(false);
  motifAjustement = '';
  readonly estTitulaire = computed(() => this.authService.currentUser()?.roleOfficine === 'TITULAIRE');
  /** Import du stock par fichier Excel (2026-12-01). */
  readonly importOuvert = signal(false);
  readonly messageImport = signal('');

  importTermine(n: number): void {
    this.importOuvert.set(false);
    this.messageImport.set(this.i18n.t('PHARMACIEN.IMPORT_STOCK.OK_MSG', { n }));
    this.loadStocks();
  }
  /** Ranger un produit : le titulaire, l'adjoint, le preparateur (comme l'API). */
  readonly peutRanger = computed(() =>
    ['TITULAIRE', 'ADJOINT', 'PREPARATEUR'].includes(this.authService.currentUser()?.roleOfficine ?? ''));

  // ── Les rayons (2026-11-23) ──────────────────────────────────────
  readonly rayons = signal<RayonOfficineView[]>([]);
  /** '' : tous ; 'SANS' : les produits sans rayon ; sinon l'id d'un rayon. */
  readonly rayonFiltre = signal('');
  /** Les rayons proposes au filtre : ceux de la famille choisie, s'il y en a une. */
  readonly rayonsDuFiltre = computed(() => {
    const famille = this.categorieFiltre();
    return this.rayons().filter((r) => !famille || r.categorie === famille);
  });
  readonly stockInventaire = computed(() =>
    this.stocks().find((stock) => stock.id === this.inventaireStockId()) ?? null);
  readonly produitsLocaux = computed(() => this.medicaments().filter((m) => m.estPropreOfficine));
  readonly categoriesLocales: Exclude<CategorieProduit, 'MEDICAMENT'>[] = [
    'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE',
    'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE',
  ];
  formProduit = {
    libelle: '',
    categorie: 'PARAPHARMACIE' as Exclude<CategorieProduit, 'MEDICAMENT'>,
    prixUnitaireGnf: null as number | null,
    seuilAlerte: 10,
    unite: 'unite',
    codeBarres: '',
  };

  // Formulaire réapprovisionnement
  formReappro = {
    idMedicament: '',
    quantiteAjoutee: null as number | null,
    datePeremption: '',
    margeGnf: null as number | null
  };

  /** Les colonnes du document imprime **et** du fichier : les memes.
   * C'est ce qui empeche la feuille et le tableur de se contredire. */
  readonly colonnes: ColonneExport<StockPharmacieView>[] = [
    { titre: 'EXPORT.COL.PRODUIT', valeur: (s) => s.medicament.libelle },
    { titre: 'EXPORT.COL.QUANTITE', valeur: (s) => s.quantite, nombre: true },
    { titre: 'EXPORT.COL.UNITE', valeur: (s) => s.unite },
    { titre: 'EXPORT.COL.SEUIL_ALERTE', valeur: (s) => s.seuilAlerte, nombre: true },
    // Ce qu'on vient chercher quand on imprime : ce qu'il faut commander.
    { titre: 'EXPORT.COL.ETAT', valeur: (s) => (s.quantite === 0 ? 'Rupture' : s.quantite <= s.seuilAlerte ? 'À commander' : 'Suffisant') },
    { titre: 'EXPORT.COL.PEREMPTION_PROCHE', valeur: (s) => (s.peremptionLaPlusProche ? new Date(s.peremptionLaPlusProche) : null) },
    { titre: 'EXPORT.COL.VENDUS_30J', valeur: (s) => s.vendus30j, nombre: true },
    { titre: 'EXPORT.COL.COUVERTURE_JOURS', valeur: (s) => this.couverture(s), nombre: true },
  ];

  ngOnInit() {
    this.loadStocks();
    this.loadRayons();
    this.loadMedicaments();
    if (this.estTitulaire()) this.loadMouvementsStock();
  }

  loadMouvementsStock(): void {
    this.isLoadingMouvements.set(true);
    this.pharmacienService.getMouvementsStock().subscribe({
      next: (response) => {
        this.mouvementsStock.set(response.success ? response.data ?? [] : []);
        this.isLoadingMouvements.set(false);
        if (!response.success) this.errorMsg.set(this.i18n.t('PHARMACIEN.STOCKS.ERR_MOVEMENTS'));
      },
      error: () => {
        this.isLoadingMouvements.set(false);
        this.errorMsg.set(this.i18n.t('PHARMACIEN.STOCKS.ERR_MOVEMENTS'));
      },
    });
  }

  ouvrirInventaire(stock: StockPharmacieView): void {
    this.inventaireStockId.set(stock.id);
    this.inventaireLots.set([]);
    this.motifAjustement = '';
    this.isLoadingLots.set(true);
    this.errorMsg.set('');
    this.pharmacienService.getLots(stock.medicament.id).subscribe({
      next: (response) => {
        this.isLoadingLots.set(false);
        if (!response.success || !response.data) {
          this.errorMsg.set(this.i18n.t('PHARMACIEN.STOCKS.ERR_LOTS'));
          return;
        }
        this.inventaireLots.set(response.data.map((lot) => ({ ...lot, quantiteComptee: lot.quantite })));
      },
      error: () => {
        this.isLoadingLots.set(false);
        this.errorMsg.set(this.i18n.t('PHARMACIEN.STOCKS.ERR_LOTS'));
      },
    });
  }

  /** PH1 : une sortie, une quarantaine ou un rappel a change le lot. */
  apresActionLot(): void {
    this.loadStocks();
    this.loadMouvementsStock();
    const stock = this.stocks().find((item) => item.id === this.inventaireStockId());
    if (stock) this.ouvrirInventaire(stock);
  }

  fermerInventaire(): void {
    this.inventaireStockId.set(null);
    this.inventaireLots.set([]);
    this.motifAjustement = '';
  }

  ajusterLot(lot: LotStockView & { quantiteComptee: number }): void {
    const motif = this.motifAjustement.trim();
    if (!Number.isInteger(lot.quantiteComptee) || lot.quantiteComptee < 0 || motif.length < 5) {
      this.errorMsg.set(this.i18n.t('PHARMACIEN.STOCKS.ERR_ADJUSTMENT_FIELDS'));
      return;
    }
    this.isSaving.set(true);
    this.errorMsg.set('');
    this.pharmacienService.ajusterLotStock(lot.id, {
      quantiteComptee: lot.quantiteComptee,
      motif,
    }).subscribe({
      next: (response) => {
        this.isSaving.set(false);
        if (!response.success || !response.data) {
          this.errorMsg.set(this.i18n.t('PHARMACIEN.STOCKS.ERR_ADJUSTMENT'));
          return;
        }
        this.successMsg.set(response.data.variation === 0
          ? this.i18n.t('PHARMACIEN.STOCKS.ADJUSTMENT_UNCHANGED')
          : this.i18n.t('PHARMACIEN.STOCKS.ADJUSTMENT_SUCCESS'));
        this.loadStocks();
        this.loadMouvementsStock();
        const stock = this.stocks().find((item) => item.id === this.inventaireStockId());
        if (stock) this.ouvrirInventaire(stock);
      },
      error: (err) => {
        this.isSaving.set(false);
        this.errorMsg.set(err?.error?.error ?? this.i18n.t('PHARMACIEN.STOCKS.ERR_ADJUSTMENT'));
      },
    });
  }

  // ── L'historique, en entrees et sorties (2026-11-24) ───────────────
  readonly sensMouvement = signal<'TOUS' | SensMouvement>('TOUS');
  readonly sensDisponibles = ['TOUS', 'ENTREE', 'SORTIE'] as const;
  private readonly mouvementsLisibles = computed(() =>
    this.mouvementsStock().map((m) => ({ m, l: mouvementLisible(m) })));
  readonly mouvementsAffiches = computed(() => {
    const sens = this.sensMouvement();
    return this.mouvementsLisibles().filter(({ l }) => sens === 'TOUS' || l.sens === sens);
  });
  readonly compteParSens = computed(() => {
    const liste = this.mouvementsLisibles();
    return {
      TOUS: liste.length,
      ENTREE: liste.filter(({ l }) => l.sens === 'ENTREE').length,
      SORTIE: liste.filter(({ l }) => l.sens === 'SORTIE').length,
    };
  });

  labelMouvement(type: MouvementStockView['type']): string {
    return this.i18n.t(`PHARMACIEN.STOCKS.MOVEMENT_${type}`);
  }

  loadStocks() {
    this.isLoading.set(true);
    this.erreurChargement.set(null);
    this.pharmacienService.getStocks().subscribe({
      next: (response) => {
        if (response.success && response.data) {
          const data = response.data as unknown as StockPharmacieView[];
          this.stocks.set(data);
          this.totalMedicaments.set(data.length);
          this.stocksCritiques.set(data.filter((s: StockPharmacieView) => s.quantite <= s.seuilAlerte).length);
          this.stocksNormaux.set(data.filter((s: StockPharmacieView) => s.quantite > s.seuilAlerte).length);
        }
        this.isLoading.set(false);
      },
      error: (err) => { this.isLoading.set(false); this.erreurChargement.set(messageDErreur(err, this.i18n)); }
    });
  }

  private loadRayons() {
    this.pharmacienService.getRayons().subscribe({
      next: (r) => this.rayons.set(r.data ?? []),
      error: () => {},
    });
  }

  /** Ranger un produit : rayon, endroit exact, froid. */
  ouvrirRangement(s: StockPharmacieView, codeScanne?: string): void {
    const data: RangementDialogData = {
      idStock: s.id,
      produit: s.medicament.libelle,
      categorie: s.medicament.categorie,
      idRayon: s.rayon?.id ?? null,
      emplacement: s.emplacement ?? null,
      conserverAuFroid: !!s.conserverAuFroid,
      codeBarres: codeScanne ?? s.codeBarres ?? null,
      rayons: this.rayons(),
    };
    this.dialog.open(RangementDialogComponent, { data, width: '480px', maxWidth: '96vw', autoFocus: false })
      .afterClosed().subscribe((ok) => {
        if (ok) {
          this.successMsg.set(this.i18n.t('PHARMACIEN.RANGEMENT.OK'));
          if (codeScanne) this.stockAAssocier.set('');
          this.loadStocks();
          this.loadRayons();
        }
      });
  }

  /** Organiser les rayons : le titulaire. */
  ouvrirRayons(): void {
    this.dialog.open(RayonsDialogComponent, { data: { rayons: this.rayons() }, width: '640px', maxWidth: '96vw', autoFocus: false })
      .afterClosed().subscribe((modifie) => { if (modifie) { this.loadRayons(); this.loadStocks(); } });
  }

  // ── Le code-barres (2026-11-28) ─────────────────────────────────────
  //
  // La douchette tape le code dans la recherche, comme un clavier. Connu, il
  // isole son produit ; inconnu, on propose de l'attacher a un produit du
  // stock, ou de creer le produit avec.

  /** La camera ouverte pour lire une boite. */
  readonly cameraOuverte = signal(false);

  /** Lu par la camera : comme si la douchette l'avait tape dans la recherche. */
  onCodeCamera(code: string): void {
    this.cameraOuverte.set(false);
    this.searchQuery.set(code);
  }

  /** Le produit choisi pour recevoir le code inconnu. */
  readonly stockAAssocier = signal('');

  /** Le code tape ou scanne, s'il ressemble a un code-barres et que personne ne le porte. */
  readonly codeInconnu = computed<string | null>(() => {
    const code = codeBarresDe(this.searchQuery() ?? '');
    if (!code || this.isLoading()) return null;
    return this.stocks().some((s) => s.codeBarres === code) ? null : code;
  });

  /** Les produits qui n'ont pas encore de code : ceux qu'on attache d'abord. */
  readonly optionsAssociation = computed<OptionListe[]>(() => this.stocks()
    .filter((s) => !s.codeBarres)
    .map((s) => ({
      valeur: s.id,
      libelle: this.getMedicamentLabel(s),
      recherche: [s.medicament.nomCommercial, s.rayon?.nom].filter(Boolean).join(' '),
    })));

  associerCode(code: string): void {
    const stock = this.stocks().find((s) => s.id === this.stockAAssocier());
    if (stock) this.ouvrirRangement(stock, code);
  }

  creerAvecCode(code: string): void {
    this.ouvrirCreationProduit();
    this.formProduit.codeBarres = code;
  }

  /** « Rayon 3 · Laits 1er âge » : ce que le comptoir lit pour trouver le produit. */
  rangement(s: StockPharmacieView): string {
    return [s.rayon?.nom, s.emplacement].filter(Boolean).join(' · ');
  }

  private loadMedicaments() {
    this.pharmacienService.getMedicaments().subscribe({
      next: (response) => {
        if (response.success && response.data) {
          this.medicaments.set(response.data as unknown as MedicamentTarifeView[]);
        }
      },
      error: () => {}
    });
  }

  /** Le produit a reapprovisionner : on peut taper pour filtrer. */
  readonly optionsReappro = computed<OptionListe[]>(() => this.medicaments().map((m) => ({
    valeur: m.id,
    libelle: m.libelle,
    recherche: [m.dci, m.nomCommercial].filter(Boolean).join(' '),
  })));

  get medicamentOptions() {
    return this.medicaments().map(m => ({ label: m.libelle, value: m.id }));
  }

  /**
   * Le stock tel qu'il est affiche : recherche, filtre d'etat et tri
   * appliques. L'export reprend exactement ces lignes, dans cet ordre.
   *
   * `computed` et non un accesseur : l'accesseur refabriquait le tableau a
   * chaque cycle de detection, donc l'entree de `<app-export-liste>`
   * changeait d'identite sans arret.
   */
  readonly stocksFiltres = computed<StockPharmacieView[]>(() => {
    const filtre = this.filtreEtat();
    const { colonne, sens } = this.tri();
    const facteur = sens === 'asc' ? 1 : -1;
    return this.stocksRecherches()
      .filter((s) => this.correspondAuFiltre(s, filtre))
      .sort((a, b) => facteur * this.comparer(a, b, colonne)
        // A egalite, ordre alphabetique stable quel que soit le sens.
        || a.medicament.libelle.localeCompare(b.medicament.libelle, 'fr'));
  });

  readonly colonnesTableau: { id: ColonneTri; titre: string; num?: boolean }[] = [
    { id: 'produit', titre: 'PHARMACIEN.STOCKS.COL_PRODUIT' },
    { id: 'quantite', titre: 'PHARMACIEN.STOCKS.COL_QUANTITE', num: true },
    { id: 'ventes', titre: 'PHARMACIEN.STOCKS.COL_VENTES', num: true },
    { id: 'etat', titre: 'PHARMACIEN.STOCKS.COL_ETAT' },
    { id: 'prix', titre: 'PHARMACIEN.STOCKS.COL_PRIX', num: true },
    { id: 'peremption', titre: 'PHARMACIEN.STOCKS.COL_PEREMPTION' },
  ];

  /**
   * Filtres : ce que le pharmacien vient chercher sur cet ecran. Les deux
   * derniers viennent du rythme des ventes : ce qui va manquer, et ce qui
   * dort en rayon (de l'argent immobilise, et des peremptions a venir).
   */
  readonly filtresEtat: FiltreEtat[] = ['TOUS', 'CRITIQUE', 'FAIBLE', 'NORMAL', 'PEREMPTION', 'A_COMMANDER', 'SANS_VENTE'];
  readonly couvertureMin = COUVERTURE_MIN_JOURS;

  /** Filtrer par type de produit, et par forme (comprime, sirop...). */
  readonly categorieFiltre = signal<CategorieProduit | ''>('');
  readonly formeFiltre = signal('');

  /** Les categories presentes dans le stock, dans l'ordre du catalogue. */
  readonly categoriesPresentes = computed<CategorieProduit[]>(() => {
    const presentes = new Set(this.stocks().map((s) => s.medicament.categorie));
    return ORDRE_CATEGORIES.filter((c) => presentes.has(c));
  });

  /** Les formes presentes, une seule fois chacune malgre les accents et la casse. */
  readonly formesPresentes = computed<string[]>(() => {
    const parCle = new Map<string, string>();
    for (const s of this.stocks()) {
      const f = s.medicament.forme?.trim();
      if (f && !parCle.has(normaliser(f))) parCle.set(normaliser(f), f);
    }
    return [...parCle.values()].sort((a, b) => a.localeCompare(b, 'fr'));
  });

  /** Pour combien de jours de ventes il reste du stock, au rythme des 30 derniers jours. */
  couverture(s: StockPharmacieView): number | null {
    if (!s.vendus30j) return null;
    return Math.floor(s.quantite / (s.vendus30j / 30));
  }

  /** Les plus vendus d'abord, sur tout le stock. */
  voirLesPlusVendus(): void {
    this.filtreEtat.set('TOUS');
    this.tri.set({ colonne: 'ventes', sens: 'desc' });
  }
  readonly filtreEtat = signal<FiltreEtat>('TOUS');
  /** Par defaut : ce qu'il faut commander d'abord. */
  readonly tri = signal<{ colonne: ColonneTri; sens: 'asc' | 'desc' }>({ colonne: 'etat', sens: 'asc' });

  /**
   * Recherche, categorie et forme : sert aussi a compter les produits de
   * chaque filtre. **Sans accents ni casse** : « paracetamol » trouvait
   * jusqu'au 2026-11-22 tout sauf « Paracétamol ».
   */
  private readonly stocksRecherches = computed<StockPharmacieView[]>(() => {
    const q = normaliser(this.searchQuery() ?? '');
    const code = codeBarresDe(this.searchQuery() ?? '');
    const categorie = this.categorieFiltre();
    const forme = normaliser(this.formeFiltre());
    const rayon = this.rayonFiltre();
    return this.stocks().filter((s) => {
      const m = s.medicament;
      if (categorie && m.categorie !== categorie) return false;
      if (forme && normaliser(m.forme ?? '') !== forme) return false;
      if (rayon === 'SANS' && s.rayon) return false;
      if (rayon && rayon !== 'SANS' && s.rayon?.id !== rayon) return false;
      if (!q) return true;
      // Le code scanne designe sa ligne, et elle seule.
      if (code) return s.codeBarres === code;
      // Le rayon et l'emplacement se cherchent aussi : « frigo », « laits ».
      return [m.libelle, m.dci, m.nomCommercial, m.classeTherapeutique, s.rayon?.nom, s.emplacement]
        .some((t) => !!t && normaliser(t).includes(q));
    });
  });

  readonly compteParFiltre = computed<Record<FiltreEtat, number>>(() => {
    const liste = this.stocksRecherches();
    const compte = { TOUS: 0, CRITIQUE: 0, FAIBLE: 0, NORMAL: 0, PEREMPTION: 0, A_COMMANDER: 0, SANS_VENTE: 0 } as Record<FiltreEtat, number>;
    for (const f of this.filtresEtat) compte[f] = liste.filter((s) => this.correspondAuFiltre(s, f)).length;
    return compte;
  });

  trierPar(colonne: ColonneTri): void {
    const actuel = this.tri();
    this.tri.set(actuel.colonne === colonne
      ? { colonne, sens: actuel.sens === 'asc' ? 'desc' : 'asc' }
      // Les ventes se lisent des plus fortes aux plus faibles.
      : { colonne, sens: colonne === 'ventes' ? 'desc' : 'asc' });
  }

  ariaSort(colonne: ColonneTri): 'ascending' | 'descending' | 'none' {
    const { colonne: active, sens } = this.tri();
    if (active !== colonne) return 'none';
    return sens === 'asc' ? 'ascending' : 'descending';
  }

  private rangNiveau(s: StockPharmacieView): number {
    if (s.quantite <= s.seuilAlerte) return 0;
    if (s.quantite <= s.seuilAlerte * 2) return 1;
    return 2;
  }

  private correspondAuFiltre(s: StockPharmacieView, filtre: FiltreEtat): boolean {
    switch (filtre) {
      case 'CRITIQUE': return this.rangNiveau(s) === 0;
      case 'FAIBLE': return this.rangNiveau(s) === 1;
      case 'NORMAL': return this.rangNiveau(s) === 2;
      case 'PEREMPTION': return this.isExpireSoon(s);
      // Ce qui se vend, et qui manquera avant deux semaines a ce rythme.
      case 'A_COMMANDER': {
        const jours = this.couverture(s);
        return jours !== null && jours < COUVERTURE_MIN_JOURS;
      }
      // En rayon, et pas une sortie en 90 jours.
      case 'SANS_VENTE': return s.quantite > 0 && s.vendus90j === 0;
      default: return true;
    }
  }

  private comparer(a: StockPharmacieView, b: StockPharmacieView, colonne: ColonneTri): number {
    switch (colonne) {
      case 'produit': return a.medicament.libelle.localeCompare(b.medicament.libelle, 'fr');
      case 'quantite': return a.quantite - b.quantite;
      case 'ventes': return a.vendus30j - b.vendus30j;
      case 'prix': return this.getPrixVente(a) - this.getPrixVente(b);
      case 'peremption': {
        // Sans date de peremption : toujours en dernier en tri croissant.
        const ta = a.peremptionLaPlusProche ? new Date(a.peremptionLaPlusProche).getTime() : Infinity;
        const tb = b.peremptionLaPlusProche ? new Date(b.peremptionLaPlusProche).getTime() : Infinity;
        return ta === tb ? 0 : ta < tb ? -1 : 1;
      }
      case 'etat':
      default:
        // Meme niveau : le plus proche de la rupture d'abord.
        return this.rangNiveau(a) - this.rangNiveau(b)
          || a.quantite / Math.max(a.seuilAlerte, 1) - b.quantite / Math.max(b.seuilAlerte, 1);
    }
  }

  reapprovisionner() {
    if (!this.formReappro.idMedicament || !this.formReappro.quantiteAjoutee) {
      this.errorMsg.set(this.i18n.t('PHARMACIEN.STOCKS.ERR_REQUIRED')); return;
    }
    this.isSaving.set(true); this.errorMsg.set('');

    const payload = {
      idMedicament: this.formReappro.idMedicament,
      quantiteAjoutee: this.formReappro.quantiteAjoutee,
      datePeremption: this.formReappro.datePeremption || undefined,
      margeGnf: this.formReappro.margeGnf ?? undefined
    };

    this.pharmacienService.reapprovisionner(payload).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showForm.set(false);
        this.formReappro = { idMedicament: '', quantiteAjoutee: null, datePeremption: '', margeGnf: null };
        this.successMsg.set(this.i18n.t('PHARMACIEN.STOCKS.SUCCESS_REAPPRO'));
        setTimeout(() => this.successMsg.set(''), 4000);
        this.loadStocks();
      },
      error: (err) => {
        this.isSaving.set(false);
        this.errorMsg.set(err?.error?.error ?? this.i18n.t('PHARMACIEN.STOCKS.ERR_REAPPRO'));
      }
    });
  }

  ouvrirCreationProduit(): void {
    this.produitEnEdition.set(null);
    this.formProduit = {
      libelle: '', categorie: 'PARAPHARMACIE', prixUnitaireGnf: null, seuilAlerte: 10, unite: 'unite', codeBarres: '',
    };
    this.showProduitForm.set(true);
    this.showCatalogueLocal.set(true);
  }

  ouvrirEditionProduit(produit: MedicamentTarifeView): void {
    if (!produit.estPropreOfficine) return;
    this.produitEnEdition.set(produit.id);
    const stock = this.stocks().find((item) => item.medicament.id === produit.id);
    this.formProduit = {
      libelle: produit.libelle,
      categorie: produit.categorie as Exclude<CategorieProduit, 'MEDICAMENT'>,
      prixUnitaireGnf: produit.prixUnitaireGnf,
      seuilAlerte: stock?.seuilAlerte ?? 10,
      unite: stock?.unite ?? 'unite',
      codeBarres: '',
    };
    this.showProduitForm.set(true);
    this.showCatalogueLocal.set(true);
  }

  annulerEditionProduit(): void {
    this.showProduitForm.set(false);
    this.produitEnEdition.set(null);
  }

  enregistrerProduit(): void {
    const libelle = this.formProduit.libelle.trim();
    const prix = this.formProduit.prixUnitaireGnf;
    if (!libelle || !prix || prix < 1) {
      this.errorMsg.set(this.i18n.t('PHARMACIEN.STOCKS.PRODUIT_CHAMPS_REQUIS'));
      return;
    }
    this.isSaving.set(true);
    this.errorMsg.set('');
    this.successMsg.set('');
    const dto: CreateProduitOfficineDto = {
      libelle,
      categorie: this.formProduit.categorie,
      prixUnitaireGnf: Math.trunc(prix),
      seuilAlerte: this.formProduit.seuilAlerte,
      unite: this.formProduit.unite.trim(),
    };
    const id = this.produitEnEdition();
    const code = codeScanne(this.formProduit.codeBarres);
    const requete = id
      ? this.pharmacienService.modifierProduitOfficine(id, dto)
      : this.pharmacienService.creerProduitOfficine(code ? { ...dto, codeBarres: code } : dto);
    requete.subscribe({
      next: () => {
        this.isSaving.set(false);
        this.showProduitForm.set(false);
        this.produitEnEdition.set(null);
        this.successMsg.set(this.i18n.t(id
          ? 'PHARMACIEN.STOCKS.PRODUIT_MODIFIE'
          : 'PHARMACIEN.STOCKS.PRODUIT_CREE'));
        this.loadMedicaments();
        this.loadStocks();
      },
      error: (err) => {
        this.isSaving.set(false);
        this.errorMsg.set(err?.error?.error ?? this.i18n.t('PHARMACIEN.STOCKS.PRODUIT_ERR'));
      },
    });
  }

  /**
   * B3 : la fenetre de confirmation de l'application, pas celle du navigateur
   * (`window.confirm`) - qui ne suit ni la langue ni le theme, que certains
   * navigateurs sur telephone bloquent, et qui fige la page.
   */
  desactiverProduit(produit: MedicamentTarifeView): void {
    if (!produit.estPropreOfficine) return;
    const data: ConfirmDialogData = {
      titre: this.i18n.t('PHARMACIEN.STOCKS.DESACTIVATION_TITRE'),
      texte: this.i18n.t('PHARMACIEN.STOCKS.CONFIRMER_DESACTIVATION', { produit: produit.libelle }),
      confirmer: this.i18n.t('PHARMACIEN.STOCKS.DESACTIVER_PRODUIT'),
      annuler: this.i18n.t('COMMON.CANCEL'),
      icone: 'pi-ban',
      danger: true,
    };
    this.dialog.open(ConfirmDialogComponent, { data, width: '420px', maxWidth: '96vw', autoFocus: false })
      .afterClosed().subscribe((ok) => { if (ok) this.envoyerDesactivation(produit); });
  }

  private envoyerDesactivation(produit: MedicamentTarifeView): void {
    this.isSaving.set(true);
    this.errorMsg.set('');
    this.pharmacienService.desactiverProduitOfficine(produit.id).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.successMsg.set(this.i18n.t('PHARMACIEN.STOCKS.PRODUIT_DESACTIVE'));
        this.loadMedicaments();
        this.loadStocks();
      },
      error: (err) => {
        this.isSaving.set(false);
        this.errorMsg.set(err?.error?.error ?? this.i18n.t('PHARMACIEN.STOCKS.PRODUIT_ERR'));
      },
    });
  }

  estProduitLocal(idMedicament: string): boolean {
    return this.medicaments().some((m) => m.id === idMedicament && m.estPropreOfficine);
  }

  /**
   * Le libelle est le nom complet du produit. On n'ajoute la DCI que si elle
   * apporte quelque chose : un article non medicamenteux n'en a pas, et la
   * formule precedente affichait « null null » pour un lait infantile.
   */
  getMedicamentLabel(s: StockPharmacieView): string {
    const m = s.medicament;
    return m.dci && !m.libelle.toLowerCase().includes(m.dci.toLowerCase())
      ? `${m.libelle} (${m.dci})`
      : m.libelle;
  }

  /** Vide pour un article non medicamenteux : il n'a ni forme ni dosage. */
  formeEtDosage(s: StockPharmacieView): string {
    return [s.medicament.forme, s.medicament.dosage].filter(Boolean).join(' · ');
  }

  getPrixVente(s: StockPharmacieView): number { return s.medicament.prixUnitaireGnf + (s.margeGnf ?? 0); }

  getNiveauSeverity(s: StockPharmacieView): 'danger' | 'warn' | 'success' {
    if (s.quantite <= s.seuilAlerte) return 'danger';
    if (s.quantite <= s.seuilAlerte * 2) return 'warn';
    return 'success';
  }

  getNiveauLabel(s: StockPharmacieView): string {
    if (s.quantite <= s.seuilAlerte) return this.i18n.t('PHARMACIEN.STOCKS.NIVEAU_CRITIQUE');
    if (s.quantite <= s.seuilAlerte * 2) return this.i18n.t('PHARMACIEN.STOCKS.NIVEAU_FAIBLE');
    return this.i18n.t('PHARMACIEN.STOCKS.NIVEAU_NORMAL');
  }

  formatDate(d?: HorodatageApi | null): string {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  formatMontant(m: number): string {
    return new Intl.NumberFormat('fr-GN', { style: 'currency', currency: 'GNF', maximumFractionDigits: 0 }).format(m);
  }

  isExpireSoon(s: StockPharmacieView): boolean {
    if (!s.peremptionLaPlusProche) return false;
    return new Date(s.peremptionLaPlusProche).getTime() - Date.now() < 30 * 24 * 60 * 60 * 1000;
  }
}
