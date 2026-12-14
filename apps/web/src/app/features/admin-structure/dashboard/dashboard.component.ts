// features/admin-structure/dashboard — l'accueil du directeur.
//
// Lot 1 du tableau de bord (2026-12-14) : l'activite de l'etablissement sur
// un jour, une semaine, un mois, un semestre ou une annee, comparee a la
// periode d'avant. Des nombres, jamais un nom ni un motif.
//
// Lot 2 (2026-12-14) : les alertes du jour, puis les services (lits,
// laboratoire, rendez-vous, consultation en ligne, stock).
//
// Lot 3 (2026-12-14) : l'affluence par jour et par heure, l'origine des
// patients, les consultations de chaque medecin, le temps de reponse de
// l'accueil, l'argent, et le rapport de la periode a imprimer ou a emporter
// dans un tableur.
//
// Chaque graphique a son tableau : les memes chiffres, lisibles sans la
// couleur ni la souris.
import { Component, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import {
  PERIODES_FINANCES,
  type AlerteTableauDeBord,
  type ApiResponse,
  type DetailsCliniqueView,
  type PeriodeFinances,
  type ServicesCliniqueView,
  type StatsStructureView,
  type TableauDeBordCliniqueView,
} from '@baobaoheath/shared-types';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { BlocGraphiqueComponent } from '../../../shared/components/graphiques/bloc-graphique.component';
import { GraphiqueColonnesComponent, type PointColonnes } from '../../../shared/components/graphiques/graphique-colonnes.component';
import { GraphiqueBarresComponent, type LigneBarres } from '../../../shared/components/graphiques/graphique-barres.component';
import { GraphiquePartsComponent, type PartGraphique } from '../../../shared/components/graphiques/graphique-parts.component';
import { GraphiquePyramideComponent, type LignePyramide } from '../../../shared/components/graphiques/graphique-pyramide.component';
import { GraphiqueChaleurComponent } from '../../../shared/components/graphiques/graphique-chaleur.component';
import { evolution, part } from '../../../shared/components/graphiques/graphiques.util';
import { ExportListeComponent, type ColonneExport } from '../../../shared/components/export-liste/export-liste.component';

/** Une ligne du rapport de la periode. */
export interface LigneRapport { rubrique: string; indicateur: string; valeur: string | number }

const JOUR_MS = 86_400_000;
/** AAAA-MM-JJ d'un instant, en UTC : l'heure de Conakry. */
const jourDe = (d: Date) => d.toISOString().slice(0, 10);

@Component({
  selector: 'app-admin-structure-dashboard',
  standalone: true,
  imports: [
    DecimalPipe, NgTemplateOutlet, RouterLink, MatButtonModule, TranslatePipe,
    BlocGraphiqueComponent, GraphiqueColonnesComponent, GraphiqueBarresComponent, GraphiquePartsComponent, GraphiquePyramideComponent,
    GraphiqueChaleurComponent, ExportListeComponent,
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class AdminStructureDashboardComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly i18n = inject(I18nService);
  private readonly datePipe = new DatePipe(inject(LOCALE_ID));

  readonly stats = signal<StatsStructureView | null>(null);

  // ── Le tableau de bord ────────────────────────────────────────────
  readonly periodes = PERIODES_FINANCES;
  readonly periode = signal<PeriodeFinances>('MOIS');
  /** Un jour de la periode affichee. */
  readonly date = signal(jourDe(new Date()));
  readonly tableau = signal<TableauDeBordCliniqueView | null>(null);
  /** Lot 2 : les services, sur la meme periode. */
  readonly services = signal<ServicesCliniqueView | null>(null);
  /** Lot 3 : l'affluence, l'equipe, l'argent, sur la meme periode. */
  readonly details = signal<DetailsCliniqueView | null>(null);
  readonly chargement = signal(true);
  readonly erreur = signal(false);
  /** Un etablissement sans soins (une pharmacie...) n'a pas ce tableau. */
  readonly sansTableau = signal(false);

  estHospital(): boolean {
    return ['HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'].includes(this.stats()?.structure?.type ?? '');
  }

  /** On ne va pas au-dela d'aujourd'hui. */
  readonly estCourante = computed(() => {
    const t = this.tableau();
    return !t || new Date(t.dateFin).getTime() > Date.now();
  });

  readonly libellePeriode = computed(() => {
    const t = this.tableau();
    if (!t) return '';
    const debut = new Date(t.dateDebut);
    const dernier = new Date(new Date(t.dateFin).getTime() - JOUR_MS);
    const f = (x: Date, format: string) => this.datePipe.transform(x, format, 'UTC') ?? '';
    switch (t.periode) {
      case 'JOUR': return f(debut, 'EEEE d MMMM y');
      case 'SEMAINE': return this.i18n.t('ADMIN_STRUCTURE.FINANCES.DU_AU', { debut: f(debut, 'd MMM'), fin: f(dernier, 'd MMM y') });
      case 'MOIS': return f(debut, 'MMMM y');
      case 'SEMESTRE': return this.i18n.t(debut.getUTCMonth() < 6 ? 'ADMIN_STRUCTURE.FINANCES.SEMESTRE_1' : 'ADMIN_STRUCTURE.FINANCES.SEMESTRE_2', { annee: debut.getUTCFullYear() });
      case 'ANNEE': return String(debut.getUTCFullYear());
    }
  });

  // ── Les chiffres ──────────────────────────────────────────────────
  readonly consultations = computed(() => {
    const c = this.tableau()?.consultations;
    return c ? c.cabinet + c.enLigne : 0;
  });

  readonly evolutions = computed(() => {
    const t = this.tableau();
    if (!t) return null;
    return {
      recus: evolution(t.patients.recus, t.patients.recusAvant),
      nouveaux: evolution(t.patients.nouveaux, t.patients.nouveauxAvant),
      consultations: evolution(this.consultations(), t.consultations.totalAvant),
      recettes: evolution(t.recettes.encaisseGnf, t.recettes.encaisseAvantGnf),
    };
  });

  /** Les lits en service : ceux qu'on peut occuper. */
  readonly occupation = computed(() => {
    const l = this.tableau()?.lits;
    if (!l) return null;
    const enService = Math.max(0, l.total - l.horsService);
    return { ...l, enService, taux: part(l.occupes, enService) };
  });

  // ── Les graphiques ────────────────────────────────────────────────
  readonly seriesVisites = computed(() => [
    { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.SERIE_REVENUS') },
    { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.SERIE_NOUVEAUX') },
  ]);

  readonly pointsVisites = computed<PointColonnes[]>(() => {
    const t = this.tableau();
    if (!t) return [];
    return t.serie.map((p) => ({ etiquette: this.etiquette(p.debut), detail: this.libelleTranche(p.debut), valeurs: [p.revenus, p.nouveaux] }));
  });

  readonly partsMode = computed<PartGraphique[]>(() => {
    const c = this.tableau()?.consultations;
    if (!c) return [];
    return [
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.MODE_CABINET'), valeur: c.cabinet },
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.MODE_EN_LIGNE'), valeur: c.enLigne },
    ];
  });

  readonly lignesActivite = computed<LigneBarres[]>(() =>
    (this.tableau()?.activite ?? []).map((a) => ({ libelle: this.libelleCategorie(a.categorie), valeur: a.nombre })));

  // ── Lot 2 : les services ───────────────────────────────────────────
  readonly seriesOccupation = computed(() => [{ libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.SERIE_OCCUPATION') }]);

  readonly pointsOccupation = computed<PointColonnes[]>(() =>
    (this.services()?.hospitalisation?.serie ?? []).map((p) => ({ etiquette: this.etiquette(p.debut), detail: this.libelleTranche(p.debut), valeurs: [p.taux] })));

  readonly seriesAnalyses = computed(() => [{ libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.SERIE_ANALYSES') }]);

  readonly pointsAnalyses = computed<PointColonnes[]>(() =>
    (this.services()?.laboratoire.serie ?? []).map((p) => ({ etiquette: this.etiquette(p.debut), detail: this.libelleTranche(p.debut), valeurs: [p.nombre] })));

  readonly lignesExamens = computed<LigneBarres[]>(() =>
    (this.services()?.laboratoire.examens ?? []).map((e) => ({ libelle: e.libelle, valeur: e.nombre })));

  readonly partsRendezVous = computed<PartGraphique[]>(() => {
    const r = this.services()?.rendezVous;
    if (!r) return [];
    return [
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.RDV_VENUS'), valeur: r.venus },
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.RDV_ABSENTS'), valeur: r.absents },
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.RDV_ANNULES'), valeur: r.annules },
    ];
  });

  /** Les absents parmi les rendez-vous passes (venus ou absents). */
  readonly tauxAbsence = computed(() => {
    const r = this.services()?.rendezVous;
    return r && r.venus + r.absents > 0 ? part(r.absents, r.venus + r.absents) : null;
  });

  readonly partsTele = computed<PartGraphique[]>(() => {
    const t = this.services()?.teleconsultation;
    if (!t) return [];
    return [
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.TELE_FAITES'), valeur: t.faites },
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.TELE_INTERROMPUES'), valeur: t.interrompues },
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.TELE_ANNULEES'), valeur: t.annulees },
    ];
  });

  /** Ou aller pour traiter une alerte ; null : rien a ouvrir d'ici. */
  lienAlerte(code: AlerteTableauDeBord): string | null {
    switch (code) {
      case 'LITS_PRESQUE_PLEINS': return '../chambres';
      case 'RUPTURES': case 'PERIMES': return '../stock';
      case 'ECART_CAISSE': return '../finances';
      default: return null;
    }
  }

  /** Les alertes graves : un lit ou un produit qui manque. */
  estGrave(code: AlerteTableauDeBord): boolean {
    return code === 'LITS_PRESQUE_PLEINS' || code === 'RUPTURES' || code === 'PERIMES';
  }

  // ── Lot 3 : l'affluence, l'equipe, l'argent ────────────────────────
  /** Lundi d'abord, comme la semaine des periodes. */
  readonly joursSemaine = computed(() =>
    Array.from({ length: 7 }, (_, i) => this.datePipe.transform(new Date(Date.UTC(2026, 11, 7 + i)), 'EEEE', 'UTC') ?? ''));

  readonly heures = Array.from({ length: 24 }, (_, h) => `${h}h`);

  readonly lignesCommunes = computed<LigneBarres[]>(() =>
    (this.details()?.communes ?? []).map((c) => ({ libelle: c.commune, valeur: c.nombre })));

  readonly lignesMedecins = computed<LigneBarres[]>(() =>
    (this.details()?.medecins ?? []).map((m) => ({
      libelle: m.nom, valeur: m.consultations,
      detail: m.enLigne > 0 ? this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.DONT_EN_LIGNE', { n: m.enLigne }) : '',
    })));

  /** Les demandes traitees en moins de 24 h, en %. */
  readonly partDans24h = computed(() => {
    const a = this.details()?.accueil;
    return a && a.traitees > 0 ? part(a.dansLes24h, a.traitees) : null;
  });

  readonly seriesArgent = computed(() => [{ libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.SERIE_ENCAISSE') }]);

  readonly pointsArgent = computed<PointColonnes[]>(() =>
    (this.details()?.argent.serie ?? []).map((p) => ({ etiquette: this.etiquette(p.debut), detail: this.libelleTranche(p.debut), valeurs: [p.encaisseGnf] })));

  readonly partsArgent = computed<PartGraphique[]>(() => {
    const a = this.details()?.argent;
    if (!a) return [];
    return [
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.ARGENT_PATIENTS'), valeur: a.payePatientsGnf },
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.ARGENT_ASSUREURS'), valeur: a.partAssureursGnf },
      { libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.ARGENT_RESTE'), valeur: a.resteGnf },
    ];
  });

  // ── Le rapport de la periode ───────────────────────────────────────
  readonly colonnesRapport: ColonneExport<LigneRapport>[] = [
    { titre: 'EXPORT.COL.RUBRIQUE', valeur: (l) => l.rubrique },
    { titre: 'EXPORT.COL.INDICATEUR', valeur: (l) => l.indicateur },
    { titre: 'EXPORT.COL.VALEUR', valeur: (l) => l.valeur, nombre: true },
  ];

  readonly sousTitreRapport = computed(() => [this.stats()?.structure?.nom, this.libellePeriode()].filter(Boolean).join(' · '));

  /** Les chiffres affiches, ligne par ligne : ce qui s'imprime est ce qu'on voit. */
  readonly lignesRapport = computed<LigneRapport[]>(() => {
    const t = this.tableau();
    if (!t) return [];
    const s = this.services();
    const d = this.details();
    const k = (cle: string, p?: Record<string, string | number>) => this.i18n.t(`ADMIN_STRUCTURE.DASHBOARD.${cle}`, p);
    const lignes: LigneRapport[] = [];
    const ajouter = (rubrique: string, indicateur: string, valeur: string | number) => lignes.push({ rubrique: k(rubrique), indicateur, valeur });

    ajouter('RUB_PATIENTS', k('PATIENTS_RECUS'), t.patients.recus);
    ajouter('RUB_PATIENTS', k('VISITES'), t.patients.visites);
    ajouter('RUB_PATIENTS', k('NOUVEAUX'), t.patients.nouveaux);
    ajouter('RUB_CONSULTATIONS', k('MODE_CABINET'), t.consultations.cabinet);
    ajouter('RUB_CONSULTATIONS', k('MODE_EN_LIGNE'), t.consultations.enLigne);
    for (const a of this.lignesActivite()) ajouter('RUB_ACTIVITE', a.libelle, a.valeur);
    const o = this.occupation();
    if (o) {
      ajouter('RUB_LITS', k('LITS'), `${o.occupes} / ${o.enService}`);
      ajouter('RUB_LITS', k('TAUX_OCCUPATION'), `${o.taux} %`);
    }
    if (s?.hospitalisation) {
      ajouter('RUB_LITS', k('ENTREES'), s.hospitalisation.entrees);
      ajouter('RUB_LITS', k('SORTIES'), s.hospitalisation.sorties);
      ajouter('RUB_LITS', k('DUREE_MOYENNE'), s.hospitalisation.dureeMoyenneJours ?? '');
    }
    if (s) {
      ajouter('RUB_LABO', k('LABO_DEMANDES'), s.laboratoire.demandes);
      ajouter('RUB_LABO', k('LABO_VALIDEES'), s.laboratoire.validees);
      ajouter('RUB_LABO', k('LABO_DELAI'), s.laboratoire.delaiMoyenHeures ?? '');
      ajouter('RUB_RDV', k('RDV_DEMANDES'), s.rendezVous.demandes.recues);
      ajouter('RUB_RDV', k('RDV_ACCEPTEES'), s.rendezVous.demandes.acceptees);
      ajouter('RUB_RDV', k('RDV_REFUSEES'), s.rendezVous.demandes.refusees);
      ajouter('RUB_RDV', k('RDV_VENUS'), s.rendezVous.venus);
      ajouter('RUB_RDV', k('RDV_ABSENTS'), s.rendezVous.absents);
      ajouter('RUB_RDV', k('RDV_ANNULES'), s.rendezVous.annules);
      ajouter('RUB_TELE', k('TELE_FAITES'), s.teleconsultation.faites);
      ajouter('RUB_TELE', k('TELE_INTERROMPUES'), s.teleconsultation.interrompues);
      ajouter('RUB_TELE', k('TELE_ANNULEES'), s.teleconsultation.annulees);
    }
    if (d) {
      ajouter('RUB_ACCUEIL', k('ACCUEIL_TRAITEES'), d.accueil.traitees);
      ajouter('RUB_ACCUEIL', k('ACCUEIL_DELAI'), d.accueil.delaiMoyenHeures ?? '');
      ajouter('RUB_ACCUEIL', k('ACCUEIL_24H'), d.accueil.dansLes24h);
      for (const m of d.medecins) ajouter('RUB_MEDECINS', m.nom, m.consultations);
      ajouter('RUB_ARGENT', k('RECETTES'), t.recettes.encaisseGnf);
      ajouter('RUB_ARGENT', k('ARGENT_FACTURE'), d.argent.factureGnf);
      ajouter('RUB_ARGENT', k('ARGENT_PATIENTS'), d.argent.payePatientsGnf);
      ajouter('RUB_ARGENT', k('ARGENT_ASSUREURS'), d.argent.partAssureursGnf);
      ajouter('RUB_ARGENT', k('ARGENT_RESTE'), d.argent.resteGnf);
    }
    return lignes;
  });

  readonly lignesAges = computed<LignePyramide[]>(() =>
    (this.tableau()?.ages ?? []).map((a) => ({
      libelle: this.i18n.t('ADMIN_STRUCTURE.DASHBOARD.ANS', { tranche: a.tranche }), gauche: a.femmes, droite: a.hommes,
    })));

  ngOnInit(): void {
    this.api.get<{ data?: StatsStructureView }>('/admin-structure/stats').subscribe({
      next: (r) => this.stats.set(r?.data ?? null),
      error: () => {},
    });
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    const params = { periode: this.periode(), date: this.date() };
    const echec = (e: { status?: number }) => {
      this.chargement.set(false);
      if (e?.status === 403) this.sansTableau.set(true); else this.erreur.set(true);
    };
    this.api.get<ApiResponse<TableauDeBordCliniqueView>>('/admin-structure/tableau-de-bord', params).subscribe({
      next: (r) => { this.tableau.set(r.data ?? null); this.chargement.set(false); },
      error: echec,
    });
    this.api.get<ApiResponse<ServicesCliniqueView>>('/admin-structure/tableau-de-bord/services', params).subscribe({
      next: (r) => this.services.set(r.data ?? null),
      error: echec,
    });
    this.api.get<ApiResponse<DetailsCliniqueView>>('/admin-structure/tableau-de-bord/details', params).subscribe({
      next: (r) => this.details.set(r.data ?? null),
      error: echec,
    });
  }

  choisir(p: PeriodeFinances): void {
    if (p === this.periode()) return;
    this.periode.set(p);
    this.charger();
  }

  precedente(): void {
    const t = this.tableau();
    if (!t) return;
    this.date.set(jourDe(new Date(new Date(t.dateDebut).getTime() - JOUR_MS)));
    this.charger();
  }

  suivante(): void {
    const t = this.tableau();
    if (!t || this.estCourante()) return;
    this.date.set(jourDe(new Date(t.dateFin)));
    this.charger();
  }

  aujourdhui(): void {
    this.date.set(jourDe(new Date()));
    this.charger();
  }

  // ── Les libelles ──────────────────────────────────────────────────
  /** L'etiquette courte sous l'axe. */
  etiquette(debut: string | Date): string {
    const t = this.tableau();
    const d = new Date(debut);
    if (!t) return '';
    if (t.pas === 'HEURE') return this.datePipe.transform(d, 'HH', 'UTC') + 'h';
    if (t.pas === 'MOIS') return this.datePipe.transform(d, 'MMM', 'UTC') ?? '';
    return this.datePipe.transform(d, t.periode === 'SEMAINE' ? 'EEE d' : 'd', 'UTC') ?? '';
  }

  /** La tranche en clair, pour l'infobulle et le tableau. */
  libelleTranche(debut: string | Date): string {
    const t = this.tableau();
    const d = new Date(debut);
    if (!t) return '';
    if (t.pas === 'HEURE') return `${this.datePipe.transform(d, 'HH:mm', 'UTC')} – ${this.datePipe.transform(new Date(d.getTime() + 3_600_000), 'HH:mm', 'UTC')}`;
    if (t.pas === 'MOIS') return this.datePipe.transform(d, 'MMMM y', 'UTC') ?? '';
    return this.datePipe.transform(d, 'EEEE d MMMM', 'UTC') ?? '';
  }

  libelleCategorie(c: string): string {
    if (c === 'EXAMEN') return this.i18n.t('ADMIN_STRUCTURE.FINANCES.EXAMENS');
    if (c === 'MEDICAMENT' || c === 'HOSPITALISATION') return this.i18n.t(`ADMIN_STRUCTURE.DASHBOARD.CAT_${c}`);
    const cle = `ADMIN_STRUCTURE.TARIFS.CAT_${c}`;
    const libelle = this.i18n.t(cle);
    return libelle === cle ? c : libelle;
  }
}
