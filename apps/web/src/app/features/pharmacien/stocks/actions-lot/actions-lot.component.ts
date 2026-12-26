// features/pharmacien/stocks/actions-lot — PH1 (2026-12-26) : un stock juste.
// Sur un lot : declarer une sortie sans vente, mettre en quarantaine (ou
// lever), et rappeler le lot aupres des patients servis.
import { Component, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { CategorieSortieStock, FournisseurView, LotStockView, RappelLotView } from '@baobaoheath/shared-types';
import { ToastrService } from 'ngx-toastr';
import { PharmacienService } from '../../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../../shared/services/i18n.service';

@Component({
  selector: 'app-actions-lot',
  standalone: true,
  imports: [DatePipe, FormsModule, TranslatePipe],
  templateUrl: './actions-lot.component.html',
  styleUrl: './actions-lot.component.scss',
})
export class ActionsLotComponent {
  private readonly service = inject(PharmacienService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly lot = input.required<LotStockView>();
  readonly unite = input('');
  /** Le stock a change : le parent recharge. */
  readonly change = output<void>();

  readonly categories: CategorieSortieStock[] = ['PERTE', 'CASSE', 'PERIME', 'USAGE_INTERNE', 'DON'];
  readonly panneau = signal<'SORTIE' | 'QUARANTAINE' | 'RAPPEL' | 'RETOUR' | null>(null);
  /** PH4 : rendre le lot au fournisseur. */
  readonly fournisseurs = signal<FournisseurView[]>([]);
  readonly idFournisseur = signal('');
  readonly enCours = signal(false);

  readonly categorie = signal<CategorieSortieStock>('PERTE');
  readonly quantite = signal<number | null>(1);
  readonly motif = signal('');
  readonly rappel = signal<RappelLotView | null>(null);
  readonly message = signal('');

  ouvrir(p: 'SORTIE' | 'QUARANTAINE' | 'RAPPEL' | 'RETOUR'): void {
    if (this.panneau() === p) { this.panneau.set(null); return; }
    this.panneau.set(p);
    this.motif.set(''); this.quantite.set(1); this.message.set('');
    if (p === 'RETOUR') {
      this.service.fournisseurs().subscribe({
        next: (r) => {
          const actifs = (r.data ?? []).filter((f) => f.actif);
          this.fournisseurs.set(actifs);
          this.idFournisseur.set(actifs[0]?.id ?? '');
        },
        error: (e) => this.erreur(e),
      });
    }
    if (p === 'RAPPEL') {
      this.rappel.set(null);
      this.service.rappelDuLot(this.lot().id).subscribe({
        next: (r) => this.rappel.set(r.data ?? null),
        error: (e) => this.erreur(e),
      });
    }
  }

  sortieValide(): boolean {
    const q = this.quantite();
    return q !== null && Number.isInteger(q) && q >= 1 && q <= this.lot().quantite && this.motif().trim().length >= 5;
  }

  declarerSortie(): void {
    if (!this.sortieValide() || this.enCours()) return;
    this.enCours.set(true);
    this.service.declarerSortie(this.lot().id, { categorie: this.categorie(), quantite: this.quantite()!, motif: this.motif().trim() }).subscribe({
      next: () => this.fini('PHARMACIEN.LOT.SORTIE_OK'),
      error: (e) => this.erreur(e),
    });
  }

  rendre(): void {
    if (!this.sortieValide() || !this.idFournisseur() || this.enCours()) return;
    this.enCours.set(true);
    this.service.creerRetourFournisseur({ idLot: this.lot().id, idFournisseur: this.idFournisseur(), quantite: this.quantite()!, motif: this.motif().trim() }).subscribe({
      next: () => this.fini('PHARMACIEN.LOT.RETOUR_OK'),
      error: (e) => this.erreur(e),
    });
  }

  mettreEnQuarantaine(): void {
    if (this.motif().trim().length < 5 || this.enCours()) return;
    this.enCours.set(true);
    this.service.mettreEnQuarantaine(this.lot().id, this.motif().trim()).subscribe({
      next: () => this.fini('PHARMACIEN.LOT.QUARANTAINE_OK'),
      error: (e) => this.erreur(e),
    });
  }

  leverQuarantaine(): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.service.leverQuarantaine(this.lot().id).subscribe({
      next: () => this.fini('PHARMACIEN.LOT.LEVEE_OK'),
      error: (e) => this.erreur(e),
    });
  }

  lancerRappel(): void {
    if (this.message().trim().length < 10 || this.enCours()) return;
    this.enCours.set(true);
    this.service.lancerRappel(this.lot().id, this.message().trim()).subscribe({
      next: (r) => { this.rappel.set(r.data ?? null); this.enCours.set(false); this.toastr.success(this.i18n.t('PHARMACIEN.LOT.RAPPEL_OK')); this.change.emit(); },
      error: (e) => this.erreur(e),
    });
  }

  private fini(cle: string): void {
    this.enCours.set(false);
    this.panneau.set(null);
    this.toastr.success(this.i18n.t(cle));
    this.change.emit();
  }

  private erreur(e: { error?: { message?: string; error?: string } }): void {
    this.enCours.set(false);
    this.toastr.error(e?.error?.message ?? e?.error?.error ?? this.i18n.t('COMMON.ERROR'));
  }
}
