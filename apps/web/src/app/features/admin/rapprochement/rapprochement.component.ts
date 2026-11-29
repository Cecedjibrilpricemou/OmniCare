// features/admin/rapprochement — le rapprochement quotidien des paiements
// avec la passerelle (EF-08-08, 2026-11-29).
//
// Chaque nuit, le serveur relit aupres de Chap Chap Pay chaque operation de la
// veille. Ce qui differe de notre base devient un ecart : paye chez nous et
// pas chez l'operateur, encaisse sur une vente annulee, autre montant,
// operation illisible. Les paiements aboutis mais non enregistres sont
// rattrapes seuls, et montres pour trace.
//
// Le super administrateur traite chaque ecart avec une note, et peut relancer
// un jour (passerelle injoignable cette nuit-la).
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { EcartPaiementView, RapprochementsView } from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-rapprochement',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './rapprochement.component.html',
  styleUrl: './rapprochement.component.scss',
})
export class RapprochementComponent implements OnInit {
  private admin = inject(AdminService);
  private i18n = inject(I18nService);
  private toastr = inject(ToastrService);

  readonly donnees = signal<RapprochementsView | null>(null);
  readonly chargement = signal(true);
  readonly erreur = signal(false);
  /** L'ecart en cours de traitement, et la note qu'on y met. */
  readonly enTraitement = signal<string | null>(null);
  readonly note = signal('');
  readonly enCours = signal<string | null>(null);

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    this.admin.rapprochements().subscribe({
      next: (r) => { this.donnees.set(r.data ?? null); this.chargement.set(false); },
      error: () => { this.erreur.set(true); this.chargement.set(false); },
    });
  }

  ouvrirTraitement(e: EcartPaiementView): void {
    this.enTraitement.set(e.id);
    this.note.set('');
  }

  traiter(e: EcartPaiementView): void {
    const note = this.note().trim();
    if (note.length < 5 || this.enCours()) return;
    this.enCours.set(e.id);
    this.admin.traiterEcartPaiement(e.id, note).subscribe({
      next: () => {
        this.enCours.set(null);
        this.enTraitement.set(null);
        this.toastr.success(this.i18n.t('ADMIN.RAPPROCHEMENT.TRAITE_OK'), this.i18n.t('COMMON.SUCCESS'));
        this.charger();
      },
      error: (err) => { this.enCours.set(null); this.signaler(err); },
    });
  }

  relancer(jour: string): void {
    if (this.enCours()) return;
    this.enCours.set(jour);
    this.admin.relancerRapprochement(jour).subscribe({
      next: () => {
        this.enCours.set(null);
        this.toastr.success(this.i18n.t('ADMIN.RAPPROCHEMENT.RELANCE_OK', { jour }), this.i18n.t('COMMON.SUCCESS'));
        this.charger();
      },
      error: (err) => { this.enCours.set(null); this.signaler(err); },
    });
  }

  private signaler(err: unknown): void {
    const e = err as { error?: { error?: string; message?: string } };
    this.toastr.error(e?.error?.error ?? e?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
  }
}
