// features/auth/reset-password/reset-password.component.ts
// Mot de passe oublie, etape 3 : le nouveau mot de passe, deux fois, puis la
// connexion. Le jeton arrive de l'etape du code par l'etat de navigation
// (forgot-password) ; `?token=` reste lu pour les liens envoyes avant le
// 2026-11-23, valables une heure.
import { LONGUEUR_MIN_MOT_DE_PASSE_PATIENT } from '@baobaoheath/shared-types';
import { Component, inject, signal, OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink, ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { AuthShellComponent } from '../../../shared/components/auth-shell/auth-shell.component';
import { ToastrService } from 'ngx-toastr';
import { PlateformeSecuriseeComponent } from '../../../shared/components/plateforme-securisee/plateforme-securisee.component';

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [PlateformeSecuriseeComponent, 
    MatButtonModule,
    MatFormFieldModule, MatInputModule,
    FormsModule, RouterLink,
    TranslatePipe, AuthShellComponent
  ],
  templateUrl: './reset-password.component.html',
  styleUrl: './reset-password.component.scss'
})
export class ResetPasswordComponent implements OnInit {
  private authService   = inject(AuthService);
  private router        = inject(Router);
  private route         = inject(ActivatedRoute);
  private i18nService   = inject(I18nService);
  private toastr        = inject(ToastrService);

  token             = '';
  nouveauMotDePasse = '';
  confirmMotDePasse = '';

  showPassword = signal(false);
  showConfirm  = signal(false);
  isLoading    = signal(false);
  success      = signal(false);
  tokenInvalid = signal(false);

  togglePassword() { this.showPassword.update(v => !v); }
  toggleConfirm()  { this.showConfirm.update(v => !v); }

  ngOnInit() {
    const etat = (history.state ?? {}) as { jeton?: unknown };
    const token = typeof etat.jeton === 'string' ? etat.jeton : this.route.snapshot.queryParamMap.get('token');
    if (!token || !/^[0-9a-f]{64}$/.test(token)) {
      this.tokenInvalid.set(true);
      return;
    }
    this.token = token;
  }

  onSubmit() {
    // S1b : le plus petit minimum (un patient) ; le serveur applique celui du
    // compte (12 pour un professionnel) et refuse les mots de passe courants.
    if (!this.nouveauMotDePasse || this.nouveauMotDePasse.length < LONGUEUR_MIN_MOT_DE_PASSE_PATIENT) {
      this.toastr.error(this.i18nService.t('AUTH.RESET.ERR_PWD_SHORT'), this.i18nService.t('COMMON.ERROR_TITLE'));
      return;
    }
    if (this.nouveauMotDePasse !== this.confirmMotDePasse) {
      this.toastr.error(this.i18nService.t('AUTH.RESET.ERR_PWD_MATCH'), this.i18nService.t('COMMON.ERROR_TITLE'));
      return;
    }

    this.isLoading.set(true);
    this.authService.resetPassword(this.token, this.nouveauMotDePasse).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.success.set(true);
        setTimeout(() => this.router.navigate(['/auth/login'], { replaceUrl: true }), 3000);
      },
      error: (err) => {
        this.isLoading.set(false);
        // Seule une demande perimee renvoie a « mot de passe oublie » ; un mot
        // de passe refuse par la regle (12 caracteres pour un professionnel)
        // affiche la raison, et la personne corrige sans tout recommencer.
        if (err?.error?.code === 'JETON_RESET_INVALIDE' || err?.status === 404) {
          this.tokenInvalid.set(true);
        } else {
          this.toastr.error(
            err?.error?.error ?? err?.error?.message ?? this.i18nService.t('AUTH.RESET.ERR_GENERIC'),
            this.i18nService.t('COMMON.ERROR_TITLE')
          );
        }
      }
    });
  }
}
