// shared/components/securite-connexion-structure — l'application
// d'authentification du personnel, reglee par l'administrateur de la
// structure (2026-12-28).
//
// La carte n'existe que si le super admin l'a deja exigee des administrateurs
// de structure. L'interrupteur seul ne change rien : il ouvre la confirmation
// (mot de passe et code de l'administrateur) ; l'API seule dit l'etat, et
// previent le personnel (courriel et notification).
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ToastrService } from 'ngx-toastr';
import type {
  ApiResponse, ModifierSecuriteConnexionStructureDto, SecuriteConnexionStructureView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-securite-connexion-structure',
  standalone: true,
  imports: [
    FormsModule, RouterLink, MatButtonModule, MatFormFieldModule, MatInputModule,
    MatSlideToggleModule, MatProgressSpinnerModule, TranslatePipe,
  ],
  templateUrl: './securite-connexion-structure.component.html',
  styleUrl: './securite-connexion-structure.component.scss',
})
export class SecuriteConnexionStructureComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly vue = signal<SecuriteConnexionStructureView | null>(null);
  readonly erreurChargement = signal(false);
  /** L'etat demande, en attente de confirmation ; null : rien en cours. */
  readonly voulu = signal<boolean | null>(null);
  readonly envoi = signal(false);
  readonly erreur = signal('');
  motDePasse = '';
  code = '';

  ngOnInit(): void {
    this.api.get<ApiResponse<SecuriteConnexionStructureView>>('/admin-structure/ma-securite-connexion').subscribe({
      next: (r) => this.vue.set(r.data ?? null),
      error: () => this.erreurChargement.set(true),
    });
  }

  demander(actif: boolean): void {
    this.erreur.set('');
    this.motDePasse = '';
    this.code = '';
    this.voulu.set(actif === this.vue()?.actif ? null : actif);
  }

  annuler(): void {
    this.demander(this.vue()?.actif ?? false);
  }

  codeValide(): boolean {
    return /^\d{6}$/.test(this.code.trim());
  }

  confirmer(): void {
    const actif = this.voulu();
    if (actif === null || this.envoi() || !this.motDePasse || !this.codeValide()) return;
    this.envoi.set(true);
    this.erreur.set('');
    const dto: ModifierSecuriteConnexionStructureDto = { actif, motDePasse: this.motDePasse, code: this.code.trim() };
    this.api.put<ApiResponse<SecuriteConnexionStructureView>>('/admin-structure/ma-securite-connexion', dto).subscribe({
      next: (r) => {
        this.envoi.set(false);
        if (r.data) this.vue.set(r.data);
        this.voulu.set(null);
        this.motDePasse = '';
        this.code = '';
        this.toastr.success(
          this.i18n.t(actif ? 'PARAMETRES.SECU.ACTIVE_OK' : 'PARAMETRES.SECU.DESACTIVE_OK'),
          this.i18n.t('COMMON.SUCCESS'),
        );
      },
      error: (err) => {
        this.envoi.set(false);
        // Un code a 6 chiffres ne resert pas : on le vide, le mot de passe reste.
        this.code = '';
        this.erreur.set(err?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
