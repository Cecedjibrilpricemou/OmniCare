// features/pharmacien/approvisionnements — l'entrée en stock par facture.
//
// Addendum du 2026-09-28, point 1.3. Chaque ligne de la facture devient un
// lot, avec sa propre date de péremption : c'est ce que l'ancien modèle ne
// savait pas porter.
//
// Deux façons de remplir : à la main, ou en scannant la facture (photo ou
// PDF). La lecture remplit les champs et signale ce qui est douteux ; **rien
// n'entre en stock sans relecture** (décision du 2026-11-21) : une ligne
// signalée bloque l'enregistrement tant que le titulaire n'a pas confirmé sa
// relecture. La facture scannée devient le justificatif.
import { Component, OnInit, WritableSignal, computed, inject, signal } from '@angular/core';
import { ListeRechercheComponent, OptionListe } from '../../../shared/components/liste-recherche/liste-recherche.component';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { ApprovisionnementView, CategorieProduit, DouteLigneFacture, LectureFactureView, LigneApprovisionnementDto } from '@baobaoheath/shared-types';

import { PharmacienService } from '../../../core/services/pharmacien.service';
import { MedicamentInfo } from '../../../core/models/pharmacien.model';
import { ColonneExport, ExportListeComponent } from '../../../shared/components/export-liste/export-liste.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { CategorieProduitPipe } from '../../../shared/pipes/categorie-produit.pipe';
import { RouterLink } from '@angular/router';
import { I18nService } from '../../../shared/services/i18n.service';

// Chaque champ est un signal, pas une propriété.
//
// L'application est zoneless : `[(ngModel)]` qui écrit dans un champ ordinaire
// — ou qui mute un objet rangé dans un signal — ne notifie personne, et le
// `computed` du total reste figé sur sa dernière valeur. Le formulaire s'était
// ainsi retrouvé avec un total faux et un bouton mort le 2026-09-30, alors que
// la compilation était verte. Angular sait lier `[(ngModel)]` à un signal
// inscriptible : le gabarit n'a pas besoin de changer.
type LigneSaisie = {
  idMedicament: WritableSignal<string>;
  quantite: WritableSignal<number | null>;
  numeroLot: WritableSignal<string>;
  datePeremption: WritableSignal<string>;
  prixAchatGnf: WritableSignal<number | null>;
  /** Le texte lu sur la facture, quand la ligne vient d'un scan. */
  libelleLu: string | null;
  /** Ce que la lecture n'a pas pu garantir sur cette ligne. */
  doutes: DouteLigneFacture[];
};

/** Le prefixe d'un justificatif qui est une facture scannee, gardee par le serveur. */
const FACTURE_SCANNEE = 'facture:';

@Component({
  selector: 'app-pharmacien-approvisionnements',
  standalone: true,
  imports: [ListeRechercheComponent, DatePipe, DecimalPipe, FormsModule, MatButtonModule, TranslatePipe, ExportListeComponent, CategorieProduitPipe, RouterLink],
  templateUrl: './approvisionnements.component.html',
  styleUrl: './approvisionnements.component.scss',
})
export class ApprovisionnementsComponent implements OnInit {
  private pharma = inject(PharmacienService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  historique = signal<ApprovisionnementView[]>([]);

  /** Ce qu'on rapproche des factures du fournisseur, ligne par ligne. */
  readonly colonnes: ColonneExport<ApprovisionnementView>[] = [
    { titre: 'EXPORT.COL.NUMERO', valeur: (a) => a.numero },
    { titre: 'EXPORT.COL.DATE_FACTURE', valeur: (a) => new Date(a.dateFacture) },
    { titre: 'EXPORT.COL.FOURNISSEUR', valeur: (a) => a.fournisseur },
    { titre: 'EXPORT.COL.NUMERO_FACTURE', valeur: (a) => a.numeroFacture },
    { titre: 'EXPORT.COL.LOTS', valeur: (a) => a.lots.length, nombre: true },
    { titre: 'EXPORT.COL.MONTANT_GNF', valeur: (a) => a.montantTotalGnf, nombre: true },
    { titre: 'EXPORT.COL.SAISI_PAR', valeur: (a) => `${a.saisiPar.prenom} ${a.saisiPar.nom}` },
    { titre: 'EXPORT.COL.SAISI_LE', valeur: (a) => new Date(a.creeLe) },
  ];
  /** Le catalogue, a plat : l'API rend des medicaments, pas des lignes de stock. */
  medicaments = signal<MedicamentInfo[]>([]);
  isLoading = signal(true);
  enCours = signal(false);
  formulaireOuvert = signal(false);

  fournisseur = signal('');
  dateFacture = signal(this.aujourdhui());
  numeroFacture = signal('');
  justificatifUrl = signal('');
  lignes = signal<LigneSaisie[]>([this.ligneVide()]);

  /** Le total de la facture, recalculé à chaque frappe. */
  readonly total = computed(() =>
    this.lignes().reduce((t, l) => t + (l.prixAchatGnf() ?? 0) * (l.quantite() ?? 0), 0)
  );

  // ── La facture scannee ────────────────────────────────────────────
  lecture = signal<LectureFactureView | null>(null);
  lectureEnCours = signal(false);
  /** Le titulaire confirme avoir relu les lignes signalees. */
  relu = signal(false);

  readonly factureScannee = computed(() => this.justificatifUrl().startsWith(FACTURE_SCANNEE));
  readonly lignesADouter = computed(() => this.lignes().filter((l) => l.doutes.length > 0).length);

  readonly peutEnregistrer = computed(() =>
    this.fournisseur().trim().length >= 2 &&
    !!this.dateFacture() &&
    this.lignes().some((l) => l.idMedicament() && (l.quantite() ?? 0) > 0) &&
    // Une ligne douteuse n'entre pas en stock sans relecture confirmee.
    (this.lignesADouter() === 0 || this.relu())
  );

  ngOnInit() {
    this.charger();
    this.pharma.getMedicaments().subscribe({ next: (r) => this.medicaments.set(r.data ?? []) });
    // PH4 : les fiches fournisseur, proposees a la saisie.
    this.pharma.fournisseurs().subscribe({ next: (r) => this.fiches.set((r.data ?? []).filter((f) => f.actif)), error: () => this.fiches.set([]) });
  }

  /** PH4 : les fiches actives ; un nom qui correspond relie la facture a sa fiche. */
  readonly fiches = signal<{ id: string; nom: string }[]>([]);
  private ficheDe(nom: string): string | undefined {
    const n = nom.trim().toLowerCase();
    return this.fiches().find((f) => f.nom.toLowerCase() === n)?.id;
  }

  private aujourdhui(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private ligneVide(): LigneSaisie {
    return {
      idMedicament: signal(''),
      quantite: signal<number | null>(null),
      numeroLot: signal(''),
      datePeremption: signal(''),
      prixAchatGnf: signal<number | null>(null),
      libelleLu: null,
      doutes: [],
    };
  }

  /**
   * La facture choisie (photo ou PDF) part au serveur, qui la lit et la garde.
   * Les champs lus remplacent le formulaire ; ce qui n'a pas ete lu reste vide.
   */
  lireFacture(evenement: Event) {
    const champ = evenement.target as HTMLInputElement;
    const fichier = champ.files?.[0];
    champ.value = '';
    if (!fichier || this.lectureEnCours()) return;
    this.lectureEnCours.set(true);
    this.pharma.lireFacture(fichier).subscribe({
      next: (r) => {
        this.lectureEnCours.set(false);
        if (r.data) this.appliquerLecture(r.data);
      },
      error: (err) => {
        this.lectureEnCours.set(false);
        const e = err as { status?: number; error?: { error?: string } };
        this.toastr.error(
          e?.status === 0 ? this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE') : e?.error?.error ?? this.i18n.t('PHARMACIEN.APPRO.SCAN_ERR'),
          this.i18n.t('COMMON.ERROR_TITLE')
        );
      },
    });
  }

  private appliquerLecture(l: LectureFactureView) {
    this.lecture.set(l);
    this.relu.set(false);
    if (l.fournisseur) this.fournisseur.set(l.fournisseur);
    if (l.dateFacture) this.dateFacture.set(l.dateFacture);
    if (l.numeroFacture) this.numeroFacture.set(l.numeroFacture);
    this.justificatifUrl.set(l.justificatif);
    const lues: LigneSaisie[] = l.lignes.map((x) => ({
      idMedicament: signal(x.idMedicament ?? ''),
      quantite: signal<number | null>(x.quantite),
      numeroLot: signal(x.numeroLot ?? ''),
      datePeremption: signal(x.datePeremption ?? ''),
      prixAchatGnf: signal<number | null>(x.prixAchatGnf),
      libelleLu: x.libelleLu,
      doutes: x.doutes,
    }));
    this.lignes.set(lues.length ? lues : [this.ligneVide()]);
  }

  /** Retirer la facture scannee : le justificatif redevient une saisie libre. */
  retirerFactureScannee() {
    this.justificatifUrl.set('');
  }

  /** Revoir la facture gardee d'un approvisionnement. */
  voirFacture(a: ApprovisionnementView) {
    this.pharma.factureApprovisionnement(a.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      },
      error: () => this.toastr.error(this.i18n.t('PHARMACIEN.APPRO.SCAN_VOIR_ERR'), this.i18n.t('COMMON.ERROR_TITLE')),
    });
  }

  aFactureScannee(a: ApprovisionnementView): boolean {
    return !!a.justificatifUrl?.startsWith(FACTURE_SCANNEE);
  }

  private charger() {
    this.isLoading.set(true);
    this.pharma.getApprovisionnements().subscribe({
      next: (r) => {
        this.historique.set(r.data ?? []);
        this.isLoading.set(false);
      },
      error: () => {
        this.isLoading.set(false);
        this.toastr.error(this.i18n.t('PHARMACIEN.APPRO.ERR_LOAD'), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }

  ajouterLigne() {
    this.lignes.update((l) => [...l, this.ligneVide()]);
  }

  retirerLigne(index: number) {
    this.lignes.update((l) => (l.length === 1 ? l : l.filter((_, i) => i !== index)));
  }

  enregistrer() {
    if (this.enCours() || !this.peutEnregistrer()) return;
    this.enCours.set(true);

    const lignes: LigneApprovisionnementDto[] = this.lignes()
      .filter((l) => l.idMedicament() && (l.quantite() ?? 0) > 0)
      .map((l) => ({
        idMedicament: l.idMedicament(),
        quantite: Number(l.quantite()),
        numeroLot: l.numeroLot().trim() || undefined,
        datePeremption: l.datePeremption() ? new Date(l.datePeremption()).toISOString() : undefined,
        prixAchatGnf: l.prixAchatGnf() === null ? undefined : Number(l.prixAchatGnf()),
      }));

    const idFournisseur = this.ficheDe(this.fournisseur());
    this.pharma.enregistrerApprovisionnement({
      fournisseur: this.fournisseur().trim(),
      ...(idFournisseur ? { idFournisseur } : {}),
      dateFacture: new Date(this.dateFacture()).toISOString(),
      numeroFacture: this.numeroFacture().trim() || undefined,
      justificatifUrl: this.justificatifUrl().trim() || undefined,
      lignes,
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.toastr.success(
          this.i18n.t('PHARMACIEN.APPRO.OK', { numero: r.data?.numero ?? '' }),
          this.i18n.t('COMMON.SUCCESS')
        );
        this.reinitialiser();
        this.charger();
      },
      error: (err) => {
        this.enCours.set(false);
        const e = err as { status?: number; error?: { error?: string } };
        this.toastr.error(
          e?.status === 0
            ? this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE')
            : e?.error?.error ?? this.i18n.t('PHARMACIEN.APPRO.ERR_ENREGISTRER'),
          this.i18n.t('COMMON.ERROR_TITLE')
        );
      },
    });
  }

  private reinitialiser() {
    this.formulaireOuvert.set(false);
    this.fournisseur.set('');
    this.dateFacture.set(this.aujourdhui());
    this.numeroFacture.set('');
    this.justificatifUrl.set('');
    this.lignes.set([this.ligneVide()]);
    this.lecture.set(null);
    this.relu.set(false);
  }

  // ── Un produit absent du catalogue (2026-12-02) ──────────────────────
  // Une ligne lue qu'aucun produit ne reconnait : le titulaire cree le
  // produit sur place, et il est aussitot choisi pour la ligne. Une officine
  // ne cree que des produits non medicamenteux ; un medicament passe par une
  // demande d'ajout au catalogue national.
  readonly categoriesLocales: Exclude<CategorieProduit, 'MEDICAMENT'>[] = [
    'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE',
  ];
  readonly creationPour = signal<LigneSaisie | null>(null);
  readonly creationLibelle = signal('');
  readonly creationCategorie = signal<Exclude<CategorieProduit, 'MEDICAMENT'>>('PARAPHARMACIE');
  readonly creationPrix = signal<number | null>(null);
  readonly creationEnCours = signal(false);

  ouvrirCreation(l: LigneSaisie): void {
    this.creationLibelle.set(l.libelleLu ?? '');
    this.creationCategorie.set('PARAPHARMACIE');
    this.creationPrix.set(l.prixAchatGnf());
    this.creationPour.set(l);
  }

  peutCreer(): boolean {
    return !this.creationEnCours() && this.creationLibelle().trim().length >= 2 && (this.creationPrix() ?? 0) > 0;
  }

  creerProduit(): void {
    const ligne = this.creationPour();
    if (!ligne || !this.peutCreer()) return;
    this.creationEnCours.set(true);
    this.pharma.creerProduitOfficine({
      libelle: this.creationLibelle().trim(),
      categorie: this.creationCategorie(),
      prixUnitaireGnf: this.creationPrix()!,
    }).subscribe({
      next: (r) => {
        this.creationEnCours.set(false);
        const produit = r.data;
        if (!produit) return;
        this.medicaments.update((m) => [...m, produit]);
        ligne.idMedicament.set(produit.id);
        // Le produit est choisi par le titulaire : plus de doute sur lui.
        ligne.doutes = ligne.doutes.filter((d) => d !== 'PRODUIT');
        this.lignes.update((l) => [...l]);
        this.creationPour.set(null);
        this.toastr.success(this.i18n.t('PHARMACIEN.APPRO.CREER_OK'));
      },
      error: (err: { error?: { error?: string } }) => {
        this.creationEnCours.set(false);
        this.toastr.error(err?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  /** Le produit de chaque ligne de facture : on peut taper pour filtrer. */
  readonly optionsProduits = computed<OptionListe[]>(() => this.medicaments().map((m) => ({
    valeur: m.id,
    libelle: this.libelleProduit(m),
    recherche: [m.dci, m.nomCommercial].filter(Boolean).join(' '),
  })));

  libelleProduit(m: MedicamentInfo): string {
    return this.composer(m.libelle, m.dosage, m.forme);
  }
  /**
   * Le libelle est le nom complet du produit. On n'ajoute la forme et le
   * dosage que s'ils n'y figurent pas deja : « Doliprane 500mg · 500mg » est
   * du bruit, et un article non medicamenteux n'a ni l'un ni l'autre.
   */
  private composer(libelle: string, dosage?: string | null, forme?: string | null): string {
    const bas = libelle.toLowerCase();
    const sup = [dosage, forme].filter((x): x is string => !!x && !bas.includes(x.toLowerCase()));
    return [libelle, ...sup].join(' · ');
  }

}
