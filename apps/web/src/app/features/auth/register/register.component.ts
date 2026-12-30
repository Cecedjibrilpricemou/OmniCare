// features/auth/register/register.component.ts
// Register public — PATIENT uniquement
// Les autres rôles (ASC, Médecin, Pharmacien) sont créés par l'ADMIN_STRUCTURE

import { Component, inject, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { AuthService, IdentiteGoogle } from '../../../core/services/auth.service';
import { RegisterPayload } from '../../../core/models/user.model';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { AuthShellComponent } from '../../../shared/components/auth-shell/auth-shell.component';
import { ToastrService } from 'ngx-toastr';
import { SuggestionsLieuxComponent } from '../../../shared/components/suggestions-lieux/suggestions-lieux.component';
import { RecaptchaComponent } from '../../../shared/components/recaptcha/recaptcha.component';
import { PlateformeService } from '../../../shared/services/plateforme.service';
import { GeographieService } from '../../../core/services/geographie.service';
import { LONGUEUR_MIN_MOT_DE_PASSE_PATIENT } from '@baobaoheath/shared-types';
import { BoutonGoogleComponent } from '../../../shared/components/bouton-google/bouton-google.component';

/** Aujourd'hui en AAAA-MM-JJ, heure locale : la borne du champ date. */
function aujourdhui(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [
    MatButtonModule,
    MatFormFieldModule, MatInputModule, MatSelectModule,
    FormsModule, RouterLink, CommonModule,
    TranslatePipe, AuthShellComponent, SuggestionsLieuxComponent, RecaptchaComponent, BoutonGoogleComponent
  ],
  templateUrl: './register.component.html',
  styleUrl: './register.component.scss'
})
export class RegisterComponent {
  private authService = inject(AuthService);
  private router = inject(Router);
  private i18nService = inject(I18nService);
  private toastr = inject(ToastrService);
  private plateforme = inject(PlateformeService);
  private route = inject(ActivatedRoute);
  /** La case « Je ne suis pas un robot » : son jeton, valable pour un seul envoi. */
  jetonRecaptcha: string | null = null;
  private recaptcha = viewChild(RecaptchaComponent);
  readonly geo = inject(GeographieService);
  /** Pas de naissance dans le futur. */
  readonly dateMax = aujourdhui();
  /** S1b : la longueur minimale, la meme que celle du serveur. */
  readonly longueurMin = LONGUEUR_MIN_MOT_DE_PASSE_PATIENT;

  // Rôle fixé à PATIENT — les autres rôles sont créés par l'admin de structure
  formData: RegisterPayload & { email?: string } = {
    nom: '', prenom: '', telephone: '', email: '', motDePasse: '', role: 'PATIENT',
    dateNaissance: '', sexe: '', prefecture: ''
  };
  confirmMotDePasse = '';

  isLoading = signal(false);
  showPassword = signal(false);
  showConfirmPassword = signal(false);

  /**
   * 2026-12-30 : la fin d'une inscription par Google. Nom et e-mail viennent
   * de Google ; il reste ce dont l'accueil a besoin. Pas de mot de passe.
   */
  google = signal<IdentiteGoogle | null>(null);
  /** La demande Google a expire (30 minutes) : le formulaire normal, et la phrase. */
  googleExpire = signal(false);

  constructor() {
    if (this.route.snapshot.queryParamMap.get('google') !== '1') return;
    this.authService.inscriptionGoogleDemandee().subscribe({
      next: (identite) => {
        this.google.set(identite);
        this.formData.prenom = identite.prenom;
        this.formData.nom = identite.nom;
        this.formData.email = identite.email;
      },
      error: () => this.googleExpire.set(true),
    });
  }

  /** « Ce n'est pas mon compte » : retour au formulaire complet, vide. */
  quitterGoogle() {
    this.google.set(null);
    this.formData.prenom = '';
    this.formData.nom = '';
    this.formData.email = '';
  }

  togglePassword() { this.showPassword.update(v => !v); }
  toggleConfirmPassword() { this.showConfirmPassword.update(v => !v); }

  private validate(): boolean {
    const errTitle = this.i18nService.t('AUTH.REGISTER.ERR_TITLE');
    if (!this.formData.nom || !this.formData.prenom) {
      this.toastr.error(this.i18nService.t('AUTH.REGISTER.ERR_NAME'), errTitle); return false;
    }
    // 2026-12-06 : la date, le sexe et la prefecture sont demandes ; le
    // serveur posait 01/01/2000, M et Conakry pour tout le monde.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(this.formData.dateNaissance) || this.formData.dateNaissance > this.dateMax
      || this.formData.dateNaissance < '1900-01-01') {
      this.toastr.error(this.i18nService.t('AUTH.REGISTER.ERR_BIRTH'), errTitle); return false;
    }
    if (this.formData.sexe !== 'M' && this.formData.sexe !== 'F') {
      this.toastr.error(this.i18nService.t('AUTH.REGISTER.ERR_SEX'), errTitle); return false;
    }
    if (!this.formData.prefecture.trim()) {
      this.toastr.error(this.i18nService.t('AUTH.REGISTER.ERR_PREFECTURE'), errTitle); return false;
    }
    if (!this.formData.telephone) {
      this.toastr.error(this.i18nService.t('AUTH.REGISTER.ERR_PHONE'), errTitle); return false;
    }
    // Par Google : ni e-mail a saisir, ni mot de passe.
    if (this.google()) return true;
    if (this.formData.email && !this.formData.email.includes('@')) {
      this.toastr.error(this.i18nService.t('AUTH.REGISTER.ERR_EMAIL'), errTitle); return false;
    }
    if (this.formData.motDePasse.length < this.longueurMin) {
      this.toastr.error(this.i18nService.t('AUTH.REGISTER.ERR_PWD_SHORT'), errTitle); return false;
    }
    if (this.formData.motDePasse !== this.confirmMotDePasse) {
      this.toastr.error(this.i18nService.t('AUTH.REGISTER.ERR_PWD_MATCH'), errTitle); return false;
    }
    return true;
  }

  onSubmit() {
    if (!this.validate()) return;
    if (this.google()) { this.terminerAvecGoogle(); return; }
    if (this.plateforme.recaptchaCleSite() && !this.jetonRecaptcha) {
      this.toastr.error(this.i18nService.t('AUTH.RECAPTCHA_COCHER'), this.i18nService.t('AUTH.REGISTER.ERR_REGISTER_TITLE'));
      return;
    }
    const jeton = this.jetonRecaptcha;
    this.jetonRecaptcha = null;

    this.isLoading.set(true);

    const payload: RegisterPayload = {
      nom: this.formData.nom,
      prenom: this.formData.prenom,
      telephone: this.formData.telephone,
      motDePasse: this.formData.motDePasse,
      dateNaissance: this.formData.dateNaissance,
      sexe: this.formData.sexe,
      prefecture: this.formData.prefecture.trim(),
      ...(this.formData.email?.trim() ? { email: this.formData.email.trim() } : {})
    };

    this.authService.register(payload, jeton).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.toastr.success(this.i18nService.t('AUTH.REGISTER.SUCCESS'), this.i18nService.t('AUTH.REGISTER.SUCCESS_TITLE'));
        setTimeout(() => this.router.navigate(['/auth/login']), 1500);
      },
      error: (err) => {
        this.isLoading.set(false);
        this.recaptcha()?.reinitialiser();
        this.toastr.error(
          err?.error?.error ?? err?.error?.message ?? err?.error?.error ?? this.i18nService.t('AUTH.REGISTER.ERR_GENERIC'),
          this.i18nService.t('AUTH.REGISTER.ERR_REGISTER_TITLE')
        );
      }
    });
  }

  /** Pas de case anti-robot : le passage par Google en tient lieu. */
  private terminerAvecGoogle() {
    this.isLoading.set(true);
    this.authService.terminerInscriptionGoogle({
      nom: this.formData.nom.trim(),
      prenom: this.formData.prenom.trim(),
      telephone: this.formData.telephone.trim(),
      dateNaissance: this.formData.dateNaissance,
      sexe: this.formData.sexe as 'M' | 'F',
      prefecture: this.formData.prefecture.trim(),
    }).subscribe({
      next: () => {
        this.isLoading.set(false);
        this.toastr.success(this.i18nService.t('AUTH.REGISTER.SUCCESS'), this.i18nService.t('AUTH.REGISTER.SUCCESS_TITLE'));
        this.router.navigate(['/patient/dashboard']);
      },
      error: (err) => {
        this.isLoading.set(false);
        this.toastr.error(
          err?.error?.error ?? err?.error?.message ?? this.i18nService.t('AUTH.REGISTER.ERR_GENERIC'),
          this.i18nService.t('AUTH.REGISTER.ERR_REGISTER_TITLE')
        );
      }
    });
  }
}
