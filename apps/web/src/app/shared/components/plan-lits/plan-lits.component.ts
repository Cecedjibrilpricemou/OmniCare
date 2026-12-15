// shared/components/plan-lits — le plan des lits de l'etablissement, pour
// l'accueil, les infirmiers, les medecins et l'administrateur (l'argent des
// cliniques, lot 6b, 2026-12-04).
//
// Une grille par service et par chambre : l'etat de chaque lit se lit a son
// icone et a son libelle, pas seulement a sa couleur. L'accueil et les
// infirmiers font le menage (« a nettoyer », puis « libre ») ; le medecin
// regarde. Le prix d'une nuit n'apparait que pour l'accueil et
// l'administrateur : l'API ne l'envoie pas aux soignants.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { ApiResponse, ChangerEtatLitDto, EtatLit, GenreChambre, LitPlanView, PlanLitsView } from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-plan-lits',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, MatButtonModule, RouterLink, TranslatePipe],
  templateUrl: './plan-lits.component.html',
  styleUrl: './plan-lits.component.scss',
})
export class PlanLitsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);
  private readonly auth = inject(AuthService);

  /**
   * Le directeur cree lui-meme les chambres : un plan vide le mene a la page
   * « Chambres et lits », dans Parametres. Le personnel lit seulement qui les cree.
   */
  readonly estDirecteur = computed(() => this.auth.userRole() === 'ADMIN_STRUCTURE');

  readonly plan = signal<PlanLitsView | null>(null);
  readonly chargement = signal(true);
  readonly erreur = signal(false);
  /** Un medecin sans etablissement : il n'a pas de lits a voir. */
  readonly sansEtablissement = signal(false);
  readonly enCours = signal(false);
  /** '' = tous les services ; '-' = les chambres sans service. */
  readonly filtreService = signal('');
  readonly seulementLibres = signal(false);
  readonly litChoisi = signal<string | null>(null);

  readonly services = computed(() => {
    const p = this.plan();
    if (!p) return [];
    const filtre = this.filtreService();
    return p.services
      .filter((s) => !filtre || (filtre === '-' ? s.id === null : s.id === filtre))
      .map((s) => ({
        ...s,
        chambres: s.chambres
          .map((c) => ({ ...c, lits: this.seulementLibres() ? c.lits.filter((l) => l.etat === 'LIBRE' && !l.occupant) : c.lits }))
          .filter((c) => c.lits.length > 0),
      }))
      .filter((s) => s.chambres.length > 0);
  });

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    this.api.get<ApiResponse<PlanLitsView>>('/lits/plan').subscribe({
      next: (r) => { this.plan.set(r.data ?? null); this.chargement.set(false); },
      error: (e: { status?: number }) => {
        this.chargement.set(false);
        if (e?.status === 403) this.sansEtablissement.set(true);
        else this.erreur.set(true);
      },
    });
  }

  libelleEtat(e: EtatLit): string {
    return this.i18n.t(`ADMIN_STRUCTURE.CHAMBRES.ETAT_${e}`);
  }

  libelleGenre(g: GenreChambre): string {
    return this.i18n.t(`ADMIN_STRUCTURE.CHAMBRES.GENRE_${g}`);
  }

  choisir(l: LitPlanView): void {
    // Un lit occupe se montre aussi : qui y est, et depuis quand.
    if (!this.plan()?.peutChangerEtat && !l.occupant) return;
    this.litChoisi.set(this.litChoisi() === l.id ? null : l.id);
  }

  changer(l: LitPlanView, etat: ChangerEtatLitDto['etat']): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.api.patch<ApiResponse<PlanLitsView>>(`/lits/${l.id}/etat`, { etat }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.litChoisi.set(null);
        if (r.data) this.plan.set(r.data);
        this.toastr.success(this.i18n.t('PLAN_LITS.ETAT_CHANGE', { lit: l.code, etat: this.libelleEtat(etat) }));
      },
      error: (e) => {
        this.enCours.set(false);
        const r = e as { error?: { error?: string } };
        this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
