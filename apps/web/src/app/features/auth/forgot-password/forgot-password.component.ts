// features/auth/forgot-password/forgot-password.component.ts
// Mot de passe oublie, en trois ecrans (2026-11-23) :
//   1. l'adresse email ;
//   2. le code a 6 chiffres recu par courriel (ici aussi) ;
//   3. le nouveau mot de passe, deux fois (reset-password), puis la connexion.
// Le jeton obtenu a l'etape 2 passe a l'etape 3 par l'etat de navigation,
// jamais par l'adresse : il ne finit ni dans l'historique ni dans un journal.
import { Component, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { AuthShellComponent } from '../../../shared/components/auth-shell/auth-shell.component';
import { SaisieCodeComponent } from '../../../shared/components/saisie-code/saisie-code.component';
import { ToastrService } from 'ngx-toastr';
import { PlateformeSecuriseeComponent } from '../../../shared/components/plateforme-securisee/plateforme-securisee.component';
import { RecaptchaComponent } from '../../../shared/components/recaptcha/recaptcha.component';
import { PlateformeService } from '../../../shared/services/plateforme.service';

/** La cle du message a afficher quand une etape echoue. */
export function messageErreurReset(err: unknown): string {
  const e = err as HttpErrorResponse | undefined;
  if (e?.status === 429) return 'AUTH.FORGOT.ERR_TROP';
  if (e?.error?.code === 'CODE_RESET_INVALIDE') return 'AUTH.FORGOT.ERR_CODE';
  if (e?.error?.code === 'RECAPTCHA') return 'AUTH.RECAPTCHA_COCHER';
  // 0 : pas de reponse ; 502 a 504 : le relais nginx n'atteint pas l'API.
  if (e?.status === 0 || e?.status === 502 || e?.status === 503 || e?.status === 504) return 'AUTH.FORGOT.ERR_RESEAU';
  return 'AUTH.RESET.ERR_GENERIC';
}

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [PlateformeSecuriseeComponent,
    MatButtonModule,
    MatFormFieldModule, MatInputModule,
    FormsModule, RouterLink,
    TranslatePipe, AuthShellComponent, SaisieCodeComponent, RecaptchaComponent,
  ],
  templateUrl: './forgot-password.component.html',
  styleUrl: './forgot-password.component.scss'
})
export class ForgotPasswordComponent {
  private authService   = inject(AuthService);
  private i18nService   = inject(I18nService);
  private toastr        = inject(ToastrService);
  private router        = inject(Router);

  private readonly saisie = viewChild(SaisieCodeComponent);
  private plateforme = inject(PlateformeService);
  /** La case « Je ne suis pas un robot » : son jeton, valable pour un seul envoi. */
  jetonRecaptcha: string | null = null;
  private readonly recaptcha = viewChild(RecaptchaComponent);

  email     = '';
  etape     = signal<'email' | 'code'>('email');
  isLoading = signal(false);
  /** Le code en cours de saisie (pour activer le bouton). */
  code      = signal('');
  expireDansMinutes = signal(15);
  /** Code renvoye par l'API en developpement (jamais en production). */
  codeDeveloppement = signal('');

  /** Etape 1 : demander le code. */
  onSubmit() {
    const email = this.email.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      this.toastr.error(this.i18nService.t('AUTH.FORGOT.ERR_EMAIL'), this.i18nService.t('COMMON.ERROR_TITLE'));
      return;
    }
    this.envoyerCode(email, false);
  }

  /** Un nouveau code : l'ancien ne vaut plus. */
  renvoyer() {
    this.envoyerCode(this.email.trim().toLowerCase(), true);
  }

  /** Retour a l'etape 1, pour corriger l'adresse. */
  changerEmail() {
    this.etape.set('email');
    this.code.set('');
    this.codeDeveloppement.set('');
  }

  /** Etape 2 : verifier le code, puis passer au nouveau mot de passe. */
  verifier(code = this.code()) {
    if (code.length !== 6 || this.isLoading()) return;
    this.isLoading.set(true);
    this.authService.verifierCodeReset(this.email.trim().toLowerCase(), code).subscribe({
      next: ({ jeton }) => {
        this.isLoading.set(false);
        this.router.navigate(['/auth/reset-password'], { state: { jeton } });
      },
      error: (err) => {
        this.isLoading.set(false);
        this.toastr.error(this.i18nService.t(messageErreurReset(err)), this.i18nService.t('COMMON.ERROR_TITLE'));
        this.code.set('');
        this.saisie()?.vider();
      },
    });
  }

  private envoyerCode(email: string, renvoi: boolean) {
    if (this.plateforme.recaptchaCleSite() && !this.jetonRecaptcha) {
      this.toastr.error(this.i18nService.t('AUTH.RECAPTCHA_COCHER'), this.i18nService.t('COMMON.ERROR_TITLE'));
      return;
    }
    const jeton = this.jetonRecaptcha;
    this.jetonRecaptcha = null;
    this.isLoading.set(true);
    // La reponse est la meme que l'adresse ait un compte ou non : on passe a
    // l'etape du code dans tous les cas.
    this.authService.forgotPassword(email, jeton).subscribe({
      next: (r) => {
        this.isLoading.set(false);
        this.recaptcha()?.reinitialiser();
        this.expireDansMinutes.set(r?.expireDansMinutes ?? 15);
        this.codeDeveloppement.set(r?.devCode ?? '');
        this.code.set('');
        this.etape.set('code');
        if (renvoi) {
          this.saisie()?.vider();
          this.toastr.success(this.i18nService.t('AUTH.FORGOT.CODE_RENVOYE'));
        } else {
          this.saisie()?.focaliser(0);
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.recaptcha()?.reinitialiser();
        this.toastr.error(this.i18nService.t(messageErreurReset(err)), this.i18nService.t('COMMON.ERROR_TITLE'));
      },
    });
  }
}
