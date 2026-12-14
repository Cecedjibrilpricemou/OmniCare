// features/admin-structure/dashboard — l'accueil du directeur.
//
// Lot 1 du tableau de bord (2026-12-14) : l'activite de l'etablissement sur
// un jour, une semaine, un mois, un semestre ou une annee, comparee a la
// periode d'avant. Des nombres, jamais un nom ni un motif.
//
// Chaque graphique a son tableau : les memes chiffres, lisibles sans la
// couleur ni la souris.
import { Component, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import {
  PERIODES_FINANCES,
  type ApiResponse,
  type PeriodeFinances,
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
import { evolution, part } from '../../../shared/components/graphiques/graphiques.util';

const JOUR_MS = 86_400_000;
/** AAAA-MM-JJ d'un instant, en UTC : l'heure de Conakry. */
const jourDe = (d: Date) => d.toISOString().slice(0, 10);

@Component({
  selector: 'app-admin-structure-dashboard',
  standalone: true,
  imports: [
    DecimalPipe, NgTemplateOutlet, RouterLink, MatButtonModule, TranslatePipe,
    BlocGraphiqueComponent, GraphiqueColonnesComponent, GraphiqueBarresComponent, GraphiquePartsComponent, GraphiquePyramideComponent,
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
    this.api.get<ApiResponse<TableauDeBordCliniqueView>>('/admin-structure/tableau-de-bord', { periode: this.periode(), date: this.date() }).subscribe({
      next: (r) => { this.tableau.set(r.data ?? null); this.chargement.set(false); },
      error: (e: { status?: number }) => {
        this.chargement.set(false);
        if (e?.status === 403) this.sansTableau.set(true); else this.erreur.set(true);
      },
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
