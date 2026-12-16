// features/admin-structure/regles-caisse — quand et comment les patients
// paient (lot A, 2026-12-15).
//
// Ces regles vivaient en haut de la page des tarifs. Elles ont leur page,
// rangee dans les parametres : on les fixe une fois, on les retouche
// rarement. Meme API, meme delegation (GESTION_TARIFS) qu'avant.
//
// A1a (2026-12-16) : le laboratoire autonome a aussi sa caisse. Pour lui, la
// regle dit « avant ou apres le prelevement » ; il n'hospitalise pas, donc
// pas de caution.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { ApiResponse, ModePaiement, ReglesCaisseView } from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

export const MODES_PAIEMENT: ModePaiement[] = ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'];

@Component({
  selector: 'app-regles-caisse',
  standalone: true,
  imports: [FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './regles-caisse.component.html',
  styleUrl: '../tarifs/tarifs.component.scss',
})
export class ReglesCaisseComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);
  private readonly permissions = inject(PermissionsService);

  /** Un laboratoire autonome : on parle du prelevement, et pas de caution. */
  readonly estLabo = computed(() => this.permissions.typeStructure() === 'LABORATOIRE');

  readonly modes = MODES_PAIEMENT;
  readonly enCours = signal(false);

  readonly paiementAvant = signal(true);
  readonly modesAcceptes = signal<ModePaiement[]>([...MODES_PAIEMENT]);
  readonly plafondRemise = signal<number | null>(0);
  /** Lot 7c : la caution demandee a l'hospitalisation ; 0, pas de caution. */
  readonly caution = signal<number | null>(0);
  readonly reglesValides = computed(() => {
    const p = this.plafondRemise();
    const c = this.caution();
    return this.modesAcceptes().length > 0 && p !== null && Number.isInteger(p) && p >= 0 && p <= 100
      && c !== null && Number.isInteger(c) && c >= 0;
  });

  ngOnInit(): void {
    this.permissions.charger();
    this.api.get<ApiResponse<ReglesCaisseView>>('/admin-structure/regles-caisse').subscribe({
      next: (r) => {
        if (!r.data) return;
        this.paiementAvant.set(r.data.paiementAvantConsultation);
        this.modesAcceptes.set(r.data.modesAcceptes);
        this.plafondRemise.set(r.data.plafondRemisePourcent);
        this.caution.set(r.data.cautionHospitalisationGnf ?? 0);
      },
      error: () => this.toastr.error(this.i18n.t('COMMON.ERROR_GENERIC')),
    });
  }

  basculerMode(mode: ModePaiement, coche: boolean): void {
    this.modesAcceptes.update((m) => (coche ? [...new Set([...m, mode])] : m.filter((x) => x !== mode)));
  }

  enregistrerRegles(): void {
    if (!this.reglesValides() || this.enCours()) return;
    this.enCours.set(true);
    const dto: ReglesCaisseView = {
      paiementAvantConsultation: this.paiementAvant(),
      modesAcceptes: this.modes.filter((m) => this.modesAcceptes().includes(m)),
      plafondRemisePourcent: this.plafondRemise()!,
      cautionHospitalisationGnf: this.caution()!,
    };
    this.api.put<ApiResponse<ReglesCaisseView>>('/admin-structure/regles-caisse', dto).subscribe({
      next: () => { this.enCours.set(false); this.toastr.success(this.i18n.t('ADMIN_STRUCTURE.TARIFS.REGLES_OK')); },
      error: (e) => {
        this.enCours.set(false);
        const r = e as { error?: { error?: string; message?: string } };
        this.toastr.error(r?.error?.error ?? r?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
