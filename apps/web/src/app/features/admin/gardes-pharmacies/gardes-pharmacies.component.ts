// features/admin/gardes-pharmacies — A2 (2026-12-26).
//
// Les gardes des pharmacies, ce soir et les 7 jours suivants, en lecture
// seule. Chaque pharmacie declare ses gardes ; l'administration nationale
// regarde seulement ou il manque une garde, prefecture par prefecture.
import { Component, OnInit, inject, signal } from '@angular/core';
import type { ApiResponse, GardesAdminView } from '@baobaoheath/shared-types';
import { ApiService } from '../../../core/services/api.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

@Component({
  selector: 'app-admin-gardes-pharmacies',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './gardes-pharmacies.component.html',
  styleUrl: './gardes-pharmacies.component.scss',
})
export class GardesPharmaciesComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly i18n = inject(I18nService);

  readonly chargement = signal(true);
  readonly erreur = signal(false);
  readonly vue = signal<GardesAdminView | null>(null);

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    this.api.get<ApiResponse<GardesAdminView>>('/gardes-pharmacies').subscribe({
      next: (r) => {
        this.vue.set(r.data ?? null);
        this.chargement.set(false);
      },
      error: () => {
        this.erreur.set(true);
        this.chargement.set(false);
      },
    });
  }

  /** « Samedi 27/12 » ; « Ce soir » pour le premier jour. */
  jour(date: string, index: number): string {
    if (index === 0) return this.i18n.t('ADMIN.GARDES.CE_SOIR');
    const d = new Date(date + 'T00:00:00Z');
    return `${this.i18n.t('COMMON.DAYS.' + d.getUTCDay())} ${date.slice(8, 10)}/${date.slice(5, 7)}`;
  }

  /** « 20:00 → lun. 08:00 » : l'heure de fin dit quand la garde s'arrete. */
  heure(iso: string): string {
    return iso.slice(11, 16);
  }
}
