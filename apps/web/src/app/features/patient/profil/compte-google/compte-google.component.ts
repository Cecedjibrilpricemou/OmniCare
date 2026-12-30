// Connexion avec Google, dans le profil du patient (2026-12-30).
//
// Lier : la page part chez Google et revient ici avec `?google=lie` (ou un
// code d'erreur). Detacher : seulement avec un mot de passe a soi, sinon le
// patient ne pourrait plus entrer. Pas dans l'application Android : Google y
// refuse la connexion (vue web integree).
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { ToastrService } from 'ngx-toastr';
import { AuthService } from '../../../../core/services/auth.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../../shared/services/i18n.service';
import { cleMessageGoogle } from '../../../../shared/components/bouton-google/bouton-google.component';

/** Partir vers Google ; isole pour les tests. */
export function allerVers(url: string): void {
  window.location.assign(url);
}

@Component({
  selector: 'app-compte-google',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './compte-google.component.html',
  styleUrl: './compte-google.component.scss',
})
export class CompteGoogleComponent {
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  readonly visible = !Capacitor.isNativePlatform();
  readonly lie = computed(() => this.auth.currentUser()?.googleLie === true);
  /** Faux seulement pour un compte cree par Google, sans mot de passe choisi. */
  readonly avecMotDePasse = computed(() => this.auth.currentUser()?.motDePasseChoisi !== false);
  readonly enCours = signal(false);
  readonly erreur = signal<string | null>(null);

  /** Pour les tests : comment on part vers Google. */
  partir: (url: string) => void = allerVers;

  constructor() {
    const google = this.route.snapshot.queryParamMap.get('google');
    if (!google) return;
    if (google === 'lie') {
      this.toastr.success(this.i18n.t('AUTH.GOOGLE.PROFIL_LIE_OK'));
      this.auth.fetchCurrentUser().subscribe({ error: () => undefined });
    } else {
      this.erreur.set(cleMessageGoogle(google));
    }
    // L'adresse redevient /patient/profil : un rechargement ne redit rien.
    this.router.navigate([], { relativeTo: this.route, queryParams: { google: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  lier() {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set(null);
    this.auth.lierGoogle().subscribe({
      next: (url) => this.partir(url),
      error: () => {
        this.enCours.set(false);
        this.erreur.set('AUTH.GOOGLE.ERR_INDISPONIBLE');
      },
    });
  }

  detacher() {
    if (this.enCours() || !this.avecMotDePasse()) return;
    this.enCours.set(true);
    this.erreur.set(null);
    this.auth.detacherGoogle().subscribe({
      next: () => {
        this.enCours.set(false);
        this.toastr.success(this.i18n.t('AUTH.GOOGLE.PROFIL_DETACHE_OK'));
      },
      error: () => {
        this.enCours.set(false);
        this.erreur.set('AUTH.GOOGLE.PROFIL_SANS_MDP');
      },
    });
  }
}
