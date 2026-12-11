// features/admin-structure/tarifs/teleconsultation — la consultation en ligne
// de la clinique (lot T2, 2026-12-11).
//
// **Le responsable seul** coche « Proposer la téléconsultation », choisit
// l'acte facturé (une consultation) et la durée d'une séance (10 à 60
// minutes). Chaque changement va au journal d'audit. Le patient ne voit
// « En ligne » que si l'administration l'a ouverte pour le pays ET que la
// clinique la propose.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import {
  DUREE_SEANCE_DEFAUT, DUREE_SEANCE_MAX, DUREE_SEANCE_MIN,
  type ApiResponse, type ReglesTeleconsultationDto, type ReglesTeleconsultationView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../../core/services/api.service';
import { I18nService } from '../../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-reglages-teleconsultation',
  standalone: true,
  imports: [DecimalPipe, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './reglages-teleconsultation.component.html',
  styleUrl: './reglages-teleconsultation.component.scss',
})
export class ReglagesTeleconsultationComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly dureeMin = DUREE_SEANCE_MIN;
  readonly dureeMax = DUREE_SEANCE_MAX;

  readonly chargement = signal(true);
  readonly enCours = signal(false);
  readonly ouverteNationalement = signal(false);
  readonly actes = signal<ReglesTeleconsultationView['actes']>([]);
  readonly proposee = signal(false);
  readonly idActe = signal<string | null>(null);
  readonly duree = signal<number | null>(DUREE_SEANCE_DEFAUT);

  readonly dureeValide = computed(() => {
    const d = this.duree();
    return d !== null && Number.isInteger(d) && d >= DUREE_SEANCE_MIN && d <= DUREE_SEANCE_MAX;
  });
  /** Proposer sans acte ferait une séance gratuite par oubli. */
  readonly valide = computed(() => this.dureeValide() && (!this.proposee() || !!this.idActe()));

  ngOnInit(): void {
    this.api.get<ApiResponse<ReglesTeleconsultationView>>('/admin-structure/teleconsultation').subscribe({
      next: (r) => { if (r.data) this.appliquer(r.data); this.chargement.set(false); },
      error: () => this.chargement.set(false),
    });
  }

  private appliquer(r: ReglesTeleconsultationView): void {
    this.ouverteNationalement.set(r.ouverteNationalement);
    this.actes.set(r.actes);
    this.proposee.set(r.proposee);
    this.idActe.set(r.idActe);
    this.duree.set(r.dureeMinutes);
  }

  enregistrer(): void {
    if (!this.valide() || this.enCours()) return;
    this.enCours.set(true);
    const dto: ReglesTeleconsultationDto = { proposee: this.proposee(), idActe: this.idActe(), dureeMinutes: this.duree()! };
    this.api.put<ApiResponse<ReglesTeleconsultationView>>('/admin-structure/teleconsultation', dto).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.appliquer(r.data);
        this.toastr.success(this.i18n.t('ADMIN_STRUCTURE.TELE.OK'), this.i18n.t('COMMON.SUCCESS'));
      },
      error: (err) => {
        this.enCours.set(false);
        const e = err as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }
}
