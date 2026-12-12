// features/admin/remboursements-seance — lot T6 (2026-12-12).
//
// Les remboursements des consultations en ligne. L'argent des paiements en
// ligne arrive sur le compte Chap Chap Pay de la plateforme : c'est donc
// l'administration de la plateforme (le super administrateur, comme pour le
// rapprochement) qui rembourse, a la main sur Chap Chap Pay, puis le marque
// fait avec la reference de l'operation. La clinique et le patient voient
// seulement l'etat. Aucun contenu medical ici.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { RemboursementSeanceView, StatutRemboursementSeance } from '@baobaoheath/shared-types';

import { AdminService } from '../../../core/services/admin.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

/** La reference Chap Chap Pay la plus courte acceptee par l'API. */
export const REFERENCE_MIN = 3;

@Component({
  selector: 'app-remboursements-seance',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './remboursements-seance.component.html',
  styleUrl: './remboursements-seance.component.scss',
})
export class RemboursementsSeanceComponent implements OnInit {
  private admin = inject(AdminService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  readonly statut = signal<StatutRemboursementSeance>('A_FAIRE');
  readonly liste = signal<RemboursementSeanceView[]>([]);
  readonly chargement = signal(true);
  readonly enCours = signal<string | null>(null);
  /** Le remboursement qu'on marque fait. */
  readonly ouvert = signal<string | null>(null);
  reference = '';

  ngOnInit(): void {
    this.charger();
  }

  voir(statut: StatutRemboursementSeance): void {
    if (this.statut() === statut) return;
    this.statut.set(statut);
    this.ouvert.set(null);
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.admin.remboursementsSeance(this.statut()).subscribe({
      next: (r) => { this.liste.set(r.data ?? []); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreur(err, 'ADMIN.REMB_SEANCE.ERR_CHARGER'); },
    });
  }

  ouvrir(r: RemboursementSeanceView): void {
    this.reference = '';
    this.ouvert.set(this.ouvert() === r.id ? null : r.id);
  }

  referenceValide(): boolean {
    return this.reference.trim().length >= REFERENCE_MIN;
  }

  marquerFait(r: RemboursementSeanceView): void {
    if (this.enCours() || this.ouvert() !== r.id || !this.referenceValide()) return;
    this.enCours.set(r.id);
    this.admin.marquerRemboursementFait(r.id, this.reference.trim()).subscribe({
      next: () => {
        this.enCours.set(null);
        this.ouvert.set(null);
        this.reference = '';
        this.liste.update((l) => l.filter((x) => x.id !== r.id));
        this.toastr.success(this.i18n.t('ADMIN.REMB_SEANCE.OK_FAIT'), this.i18n.t('COMMON.SUCCESS'));
      },
      error: (err) => { this.enCours.set(null); this.erreur(err, 'ADMIN.REMB_SEANCE.ERR_FAIT'); this.charger(); },
    });
  }

  private erreur(err: unknown, cle: string): void {
    const e = err as { status?: number; error?: { error?: string } } | null;
    this.toastr.error(
      e?.status === 0 ? this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE') : e?.error?.error ?? this.i18n.t(cle),
      this.i18n.t('COMMON.ERROR_TITLE'),
    );
  }
}
