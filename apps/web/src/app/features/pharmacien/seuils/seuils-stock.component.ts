// features/pharmacien/seuils — les seuils du stock de l'officine (lot B des
// parametres, 2026-12-15).
//
// Deux reglages du titulaire : le seuil d'alerte donne a un produit qui entre
// au stock, et le delai avant peremption a partir duquel un lot est signale.
// Le seuil peut aussi s'appliquer, s'il le demande, aux produits deja au
// stock : la case dit combien seront touches. Les autres membres de
// l'equipe lisent ces valeurs sans pouvoir les changer.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { SeuilsStockView } from '@baobaoheath/shared-types';

import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-seuils-stock',
  standalone: true,
  imports: [FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './seuils-stock.component.html',
  styleUrl: './seuils-stock.component.scss',
})
export class SeuilsStockComponent implements OnInit {
  private readonly pharma = inject(PharmacienService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly vue = signal<SeuilsStockView | null>(null);
  readonly seuil = signal<number | null>(10);
  readonly delai = signal<number | null>(90);
  /** 2026-12-26 : la marge par defaut de l'officine, en % du prix national. */
  readonly marge = signal<number | null>(15);
  readonly appliquer = signal(false);
  readonly enCours = signal(false);
  readonly erreur = signal(false);

  readonly valide = computed(() => {
    const s = this.seuil(), d = this.delai(), m = this.marge();
    return s !== null && Number.isInteger(s) && s >= 0 && s <= 100_000
      && d !== null && Number.isInteger(d) && d >= 7 && d <= 365
      && m !== null && Number.isInteger(m) && m >= 0 && m <= 200;
  });

  ngOnInit(): void {
    this.pharma.seuilsStock().subscribe({
      next: (r) => this.afficher(r.data),
      error: () => this.erreur.set(true),
    });
  }

  private afficher(v: SeuilsStockView | undefined): void {
    if (!v) return;
    this.vue.set(v);
    this.seuil.set(v.seuilAlerteDefaut);
    this.delai.set(v.delaiPeremptionJours);
    this.marge.set(v.margeDefautPct);
    this.appliquer.set(false);
  }

  enregistrer(): void {
    if (!this.valide() || this.enCours() || !this.vue()?.modifiable) return;
    this.enCours.set(true);
    this.pharma.enregistrerSeuilsStock({
      seuilAlerteDefaut: this.seuil()!,
      delaiPeremptionJours: this.delai()!,
      margeDefautPct: this.marge()!,
      ...(this.appliquer() ? { appliquerAuxProduits: true } : {}),
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.afficher(r.data);
        this.toastr.success(this.i18n.t('PARAMETRES.SEUILS.ENREGISTRES'));
      },
      error: (e) => {
        this.enCours.set(false);
        const er = e as { error?: { error?: string; message?: string } };
        this.toastr.error(er?.error?.error ?? er?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
