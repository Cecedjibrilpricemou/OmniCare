// shared/components/bouton-google — « Continuer avec Google » (2026-12-30).
//
// Patients seulement : le bouton n'est pose que sur les pages connexion et
// inscription du site patient. C'est un lien, pas un appel : la page part
// chez Google, l'API pose le cookie de la demande et y revient.
//
// Pas dans l'application Android : Google refuse la connexion dans une vue
// web integree (« disallowed_useragent »). Le bouton n'y apparait pas.
import { Component } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { environment } from '../../../../environments/environment';
import { TranslatePipe } from '../../pipes/translate.pipe';

export const URL_GOOGLE = `${environment.apiUrl}/auth/google/redirection`;

/** Les codes rendus par l'API dans `?google=`, et la phrase a montrer. */
const MESSAGES_GOOGLE: Record<string, string> = {
  indisponible: 'AUTH.GOOGLE.ERR_INDISPONIBLE',
  annule: 'AUTH.GOOGLE.ERR_ANNULE',
  expire: 'AUTH.GOOGLE.ERR_EXPIRE',
  echec: 'AUTH.GOOGLE.ERR_ECHEC',
  email_non_verifie: 'AUTH.GOOGLE.ERR_EMAIL_NON_VERIFIE',
  compte_existe: 'AUTH.GOOGLE.ERR_COMPTE_EXISTE',
  compte_indisponible: 'AUTH.GOOGLE.ERR_COMPTE_INDISPONIBLE',
  deja_lie: 'AUTH.GOOGLE.ERR_DEJA_LIE',
};

/** La cle de traduction d'un code d'erreur Google, ou null s'il n'en est pas un. */
export function cleMessageGoogle(code: string | null | undefined): string | null {
  return code && Object.prototype.hasOwnProperty.call(MESSAGES_GOOGLE, code) ? MESSAGES_GOOGLE[code] : null;
}

@Component({
  selector: 'app-bouton-google',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    @if (visible) {
    <a class="bb-auth__alt bb-google" [href]="url" data-test="bouton-google">
      <svg class="bb-google__logo" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
      </svg>
      <span>{{ 'AUTH.GOOGLE.CONTINUER' | translate }}</span>
    </a>
    }
  `,
  // Le meme habit que « Creer un compte » (.bb-auth__alt, styles/_auth.scss).
  styles: [`
    :host { display: block; }
    .bb-google { margin-bottom: 12px; }
    .bb-google { gap: 0.75rem; }
    .bb-google__logo { flex: none; }
  `],
})
export class BoutonGoogleComponent {
  readonly url = URL_GOOGLE;
  readonly visible = !Capacitor.isNativePlatform();
}
