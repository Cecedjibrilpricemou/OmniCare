// features/admin-structure/pharmacies — l'activite d'une pharmacie rattachee,
// vue par l'administrateur de sa clinique (2026-12-05). Lecture seule, des
// totaux : le chiffre de la periode (net des annulations et des
// remboursements), par mode de paiement et par equipe ; le personnel ; les
// ruptures et les lots bientot perimes. Jamais une vente detaillee ni un client.
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import type { ActivitePharmacieView, EquipeSoins, PeriodeFinances } from '@baobaoheath/shared-types';

import { AdminService } from '../../../core/services/admin.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

// 2026-12-15 : la semaine et le semestre aussi.
type Periode = PeriodeFinances;

@Component({
  selector: 'app-activite-pharmacie',
  standalone: true,
  imports: [DatePipe, DecimalPipe, MatButtonModule, TranslatePipe],
  templateUrl: './activite-pharmacie.component.html',
  styleUrl: './activite-pharmacie.component.scss',
})
export class ActivitePharmacieComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly i18n = inject(I18nService);

  readonly idPharmacie = input.required<string>();

  readonly periodes: Periode[] = ['JOUR', 'SEMAINE', 'MOIS', 'SEMESTRE', 'ANNEE'];
  readonly periode = signal<Periode>('JOUR');
  readonly vue = signal<ActivitePharmacieView | null>(null);
  readonly chargement = signal(true);
  readonly erreur = signal(false);

  /** La part de chaque moyen de paiement dans ce qui a ete encaisse. */
  readonly parts = computed(() => {
    const modes = this.vue()?.encaissementsParMode ?? [];
    const total = modes.reduce((s, m) => s + Math.max(0, m.montantGnf), 0);
    return modes.map((m) => ({ ...m, pourcent: total > 0 ? Math.round((Math.max(0, m.montantGnf) / total) * 100) : 0 }));
  });

  ngOnInit(): void {
    this.charger();
  }

  choisir(p: Periode): void {
    if (this.periode() === p) return;
    this.periode.set(p);
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    this.admin.activitePharmacie(this.idPharmacie(), this.periode()).subscribe({
      next: (r) => { this.vue.set(r.data ?? null); this.chargement.set(false); },
      error: () => { this.erreur.set(true); this.chargement.set(false); },
    });
  }

  /** La part d'une equipe dans le chiffre de la periode. */
  partEquipe(chiffre: number): number {
    const total = this.vue()?.chiffreAffairesGnf ?? 0;
    return total > 0 ? Math.max(0, Math.min(100, Math.round((chiffre / total) * 100))) : 0;
  }

  poste(role: string | null): string {
    return role ? this.i18n.t(`PHARMACIEN.AGENTS.ROLES.${role}`) : '';
  }

  equipe(e: EquipeSoins | null): string {
    return e ? this.i18n.t(`EQUIPES_OFFICINE.CHOIX_${e}`) : this.i18n.t('EQUIPES_OFFICINE.LES_DEUX');
  }
}
