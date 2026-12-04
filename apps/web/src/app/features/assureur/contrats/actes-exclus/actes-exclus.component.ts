// features/assureur/contrats/actes-exclus — les actes que la compagnie retire
// de ses contrats, dans les cliniques et les hopitaux (lot 5a, 2026-12-03).
//
// **En Guinee, le taux de la carte vaut pour tout** : une carte a 80 % fait
// payer a la compagnie 80 % de chaque acte. Seuls les actes coches ici restent
// en entier a la charge du patient.
import { Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import { CATEGORIES_EXCLUABLES, type ApiResponse, type CategorieExcluable } from '@baobaoheath/shared-types';

import { ApiService } from '../../../../core/services/api.service';
import { I18nService } from '../../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-actes-exclus-assureur',
  standalone: true,
  imports: [MatButtonModule, TranslatePipe],
  templateUrl: './actes-exclus.component.html',
  styleUrl: './actes-exclus.component.scss',
})
export class ActesExclusComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly categories = CATEGORIES_EXCLUABLES;
  readonly exclues = signal<ReadonlySet<CategorieExcluable>>(new Set());
  readonly modifie = signal(false);
  readonly enCours = signal(false);

  ngOnInit(): void {
    this.api.get<ApiResponse<CategorieExcluable[]>>('/assurance/moi/exclusions-actes').subscribe({
      next: (r) => this.exclues.set(new Set(r.data ?? [])),
    });
  }

  libelle(c: CategorieExcluable): string {
    if (c === 'EXAMEN') return this.i18n.t('ADMIN_STRUCTURE.FINANCES.EXAMENS');
    if (c === 'HOSPITALISATION') return this.i18n.t('HOSPI.CATEGORIE');
    return this.i18n.t(`ADMIN_STRUCTURE.TARIFS.CAT_${c}`);
  }

  basculer(c: CategorieExcluable, exclu: boolean): void {
    const s = new Set(this.exclues());
    if (exclu) s.add(c); else s.delete(c);
    this.exclues.set(s);
    this.modifie.set(true);
  }

  enregistrer(): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    const categories = this.categories.filter((c) => this.exclues().has(c));
    this.api.put<ApiResponse<CategorieExcluable[]>>('/assurance/moi/exclusions-actes', { categories }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.modifie.set(false);
        this.exclues.set(new Set(r.data ?? categories));
        this.toastr.success(this.i18n.t('ASSUREUR.ACTES_EXCLUS.ENREGISTRE'));
      },
      error: (e) => {
        this.enCours.set(false);
        const r = e as { error?: { error?: string } };
        this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
