// features/admin-structure/finances — l'argent de l'etablissement (l'argent
// des cliniques, lot 4, 2026-12-04).
//
// **L'administrateur** voit cette page, et le metier qui en a la delegation
// (lot M-b) : ce qui est entre, sur un jour,
// une semaine, un mois, un semestre ou une annee, et d'ou il vient (especes,
// Orange Money, MTN ; guichet, telephone, en ligne ; par acte, par caissier).
// Les caisses de la periode montrent leurs ecarts.
//
// Le graphique a toujours son tableau : les memes chiffres, lisibles sans la
// couleur ni la souris.
import { Component, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import {
  PERIODES_FINANCES,
  type ApiResponse,
  type ArgentEquipeView,
  type FinancesEtablissementView,
  type PeriodeFinances,
  type PointFinancesView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { environment } from '../../../../environments/environment';
import { PharmaciesFinancesComponent } from '../pharmacies/pharmacies-finances.component';
import { BlocGraphiqueComponent } from '../../../shared/components/graphiques/bloc-graphique.component';
import { GraphiqueColonnesComponent, type PointColonnes } from '../../../shared/components/graphiques/graphique-colonnes.component';
import { evolution } from '../../../shared/components/graphiques/graphiques.util';

const JOUR_MS = 86_400_000;
/** AAAA-MM-JJ d'un instant, en UTC : l'heure de Conakry. */
const jourDe = (d: Date) => d.toISOString().slice(0, 10);

interface Repartition {
  titre: string;
  role: string;
  total: number;
  aide?: string;
  lignes: { libelle: string; montantGnf: number; nombre: number }[];
}

@Component({
  selector: 'app-admin-finances',
  standalone: true,
  imports: [DatePipe, DecimalPipe, MatButtonModule, TranslatePipe, PharmaciesFinancesComponent, BlocGraphiqueComponent, GraphiqueColonnesComponent],
  templateUrl: './finances.component.html',
  styleUrl: './finances.component.scss',
})
export class FinancesComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly i18n = inject(I18nService);
  private readonly datePipe = new DatePipe(inject(LOCALE_ID));

  readonly periodes = PERIODES_FINANCES;
  readonly periode = signal<PeriodeFinances>('MOIS');
  /** Un jour de la periode affichee. */
  readonly date = signal(jourDe(new Date()));
  readonly donnees = signal<FinancesEtablissementView | null>(null);
  readonly chargement = signal(true);
  readonly erreur = signal(false);
  readonly enTableau = signal(false);
  /** Lot 5b : le mois du bordereau a envoyer aux assureurs (AAAA-MM). */
  readonly moisBordereau = signal(jourDe(new Date()).slice(0, 7));
  /** La tranche du graphique sous la souris ou le doigt. */
  readonly survol = signal<number | null>(null);

  /** On ne va pas au-dela d'aujourd'hui. */
  readonly estCourante = computed(() => {
    const d = this.donnees();
    return !d || new Date(d.dateFin).getTime() > Date.now();
  });

  readonly libellePeriode = computed(() => {
    const d = this.donnees();
    if (!d) return '';
    const debut = new Date(d.dateDebut);
    const dernier = new Date(new Date(d.dateFin).getTime() - JOUR_MS);
    const f = (x: Date, format: string) => this.datePipe.transform(x, format, 'UTC') ?? '';
    switch (d.periode) {
      case 'JOUR': return f(debut, 'EEEE d MMMM y');
      case 'SEMAINE': return this.i18n.t('ADMIN_STRUCTURE.FINANCES.DU_AU', { debut: f(debut, 'd MMM'), fin: f(dernier, 'd MMM y') });
      case 'MOIS': return f(debut, 'MMMM y');
      case 'SEMESTRE': return this.i18n.t(debut.getUTCMonth() < 6 ? 'ADMIN_STRUCTURE.FINANCES.SEMESTRE_1' : 'ADMIN_STRUCTURE.FINANCES.SEMESTRE_2', { annee: debut.getUTCFullYear() });
      case 'ANNEE': return String(debut.getUTCFullYear());
    }
  });

  /** L'evolution par rapport a la periode d'avant, en %, ou null sans base. */
  readonly evolution = computed(() => {
    const d = this.donnees();
    if (!d || d.encaissePrecedentGnf === 0) return null;
    return Math.round(((d.encaisseGnf - d.encaissePrecedentGnf) * 100) / d.encaissePrecedentGnf);
  });

  /** D'ou vient l'argent : par mode, par canal, par acte, par caissier. */
  readonly repartitions = computed<Repartition[]>(() => {
    const d = this.donnees();
    if (!d) return [];
    return [
      { titre: 'ADMIN_STRUCTURE.FINANCES.PAR_MODE', role: 'par-mode', total: d.encaisseGnf,
        lignes: d.parMode.map((m) => ({ libelle: this.libelleMode(m.modePaiement), montantGnf: m.montantGnf, nombre: m.nombre })) },
      { titre: 'ADMIN_STRUCTURE.FINANCES.PAR_CANAL', role: 'par-canal', total: d.encaisseGnf,
        lignes: d.parCanal.map((c) => ({ libelle: this.libelleCanal(c.canal), montantGnf: c.montantGnf, nombre: c.nombre })) },
      { titre: 'ADMIN_STRUCTURE.FINANCES.PAR_ACTE', role: 'par-acte', total: d.facturation.factureGnf, aide: 'ADMIN_STRUCTURE.FINANCES.PAR_ACTE_AIDE',
        lignes: d.parCategorie.map((c) => ({ libelle: this.libelleCategorie(c.categorie), montantGnf: c.montantGnf, nombre: c.nombre })) },
      { titre: 'ADMIN_STRUCTURE.FINANCES.PAR_CAISSIER', role: 'par-caissier', total: d.encaisseGnf,
        lignes: d.parCaissier.map((c) => ({ libelle: c.caissier ?? this.i18n.t('ADMIN_STRUCTURE.FINANCES.EN_LIGNE_PATIENT'), montantGnf: c.montantGnf, nombre: c.nombre })) },
    ];
  });

  // ── Jour et nuit (2026-12-15) ─────────────────────────────────────
  //
  // Un paiement compte pour l'equipe de l'heure ou il est encaisse, pas
  // d'apres l'equipe du caissier : l'API fait le partage.
  readonly seriesEquipes = computed(() => [
    { libelle: this.i18n.t('ADMIN_STRUCTURE.FINANCES.EQUIPE_JOUR') },
    { libelle: this.i18n.t('ADMIN_STRUCTURE.FINANCES.EQUIPE_NUIT') },
  ]);

  readonly pointsEquipes = computed<PointColonnes[]>(() =>
    (this.donnees()?.equipes?.serie ?? []).map((p) => ({
      etiquette: this.etiquette(p), detail: this.libelleTranche(p), valeurs: [p.jourGnf, p.nuitGnf],
    })));

  libelleEquipe(e: ArgentEquipeView): string {
    return this.i18n.t(e.equipe === 'JOUR' ? 'ADMIN_STRUCTURE.FINANCES.EQUIPE_JOUR' : 'ADMIN_STRUCTURE.FINANCES.EQUIPE_NUIT');
  }

  /** L'evolution d'une equipe par rapport a la periode d'avant, en %, ou null sans base. */
  evolutionEquipe(e: ArgentEquipeView): number | null {
    return evolution(e.encaisseGnf, e.encaissePrecedentGnf);
  }

  readonly maxSerie = computed(() => Math.max(0, ...(this.donnees()?.serie ?? []).map((p) => p.encaisseGnf)));

  /** Une etiquette sur deux, ou sur trois, pour que l'axe reste lisible. */
  readonly pasEtiquettes = computed(() => {
    const n = this.donnees()?.serie.length ?? 0;
    return n > 24 ? 5 : n > 12 ? 3 : 1;
  });

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    this.api.get<ApiResponse<FinancesEtablissementView>>('/admin-structure/finances', { periode: this.periode(), date: this.date() }).subscribe({
      next: (r) => { this.donnees.set(r.data ?? null); this.chargement.set(false); this.survol.set(null); },
      error: () => { this.erreur.set(true); this.chargement.set(false); },
    });
  }

  choisir(p: PeriodeFinances): void {
    if (p === this.periode()) return;
    this.periode.set(p);
    this.charger();
  }

  precedente(): void {
    const d = this.donnees();
    if (!d) return;
    this.date.set(jourDe(new Date(new Date(d.dateDebut).getTime() - JOUR_MS)));
    this.charger();
  }

  suivante(): void {
    const d = this.donnees();
    if (!d || this.estCourante()) return;
    this.date.set(jourDe(new Date(d.dateFin)));
    this.charger();
  }

  aujourdhui(): void {
    this.date.set(jourDe(new Date()));
    this.charger();
  }

  // ── Lot 5b : les assureurs ────────────────────────────────────────
  /** Le bordereau du mois, dans un onglet : pret a imprimer ou a enregistrer en PDF. */
  ouvrirBordereau(idAssureur: string): void {
    const mois = this.moisBordereau();
    if (!/^\d{4}-\d{2}$/.test(mois)) return;
    window.open(`${environment.apiUrl}/admin-structure/assurances/${encodeURIComponent(idAssureur)}/bordereau?mois=${mois}`, '_blank', 'noopener');
  }

  // ── Le graphique ──────────────────────────────────────────────────
  hauteur(p: PointFinancesView): number {
    const max = this.maxSerie();
    return max > 0 ? (p.encaisseGnf * 100) / max : 0;
  }

  etiquette(p: Pick<PointFinancesView, 'debut'>): string {
    const d = this.donnees();
    const t = new Date(p.debut);
    if (!d) return '';
    if (d.pas === 'HEURE') return this.datePipe.transform(t, 'HH', 'UTC') + 'h';
    if (d.pas === 'MOIS') return this.datePipe.transform(t, 'MMM', 'UTC') ?? '';
    return this.datePipe.transform(t, d.periode === 'SEMAINE' ? 'EEE d' : 'd', 'UTC') ?? '';
  }

  /** La tranche en clair, pour l'infobulle et le tableau. */
  libelleTranche(p: Pick<PointFinancesView, 'debut'>): string {
    const d = this.donnees();
    const t = new Date(p.debut);
    if (!d) return '';
    if (d.pas === 'HEURE') return `${this.datePipe.transform(t, 'HH:mm', 'UTC')} – ${this.datePipe.transform(new Date(t.getTime() + 3_600_000), 'HH:mm', 'UTC')}`;
    if (d.pas === 'MOIS') return this.datePipe.transform(t, 'MMMM y', 'UTC') ?? '';
    return this.datePipe.transform(t, 'EEEE d MMMM', 'UTC') ?? '';
  }

  /** La part d'un montant dans l'encaisse, en %. */
  part(montant: number, total: number): number {
    return total > 0 ? Math.round((montant * 100) / total) : 0;
  }

  // ── Les libelles ──────────────────────────────────────────────────
  libelleMode(m: string): string {
    return this.i18n.t(`PATIENT.PAIEMENTS.MODE_${m}`);
  }

  libelleCanal(c: string): string {
    return this.i18n.t(`ADMIN_STRUCTURE.FINANCES.CANAL_${c}`);
  }

  libelleCategorie(c: string): string {
    return c === 'EXAMEN' ? this.i18n.t('ADMIN_STRUCTURE.FINANCES.EXAMENS') : this.i18n.t(`ADMIN_STRUCTURE.TARIFS.CAT_${c}`);
  }
}
