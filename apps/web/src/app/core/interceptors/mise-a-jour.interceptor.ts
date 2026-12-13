// core/interceptors/mise-a-jour.interceptor.ts — A3 (2026-12-13).
//
// A chaque mise a jour, l'API redemarre pendant une ou deux minutes. nginx
// repond alors 502 : l'API ne repond pas. Les ecrans affichaient un message
// sans rapport (« Impossible de charger les textes changes »).
//
//   - **Une lecture (GET) est relue** apres 5, 10 puis 15 secondes : une
//     mise a jour courte passe sans que personne ne la voie.
//   - **Un envoi (POST, PUT…) n'est jamais rejoue** : il a pu etre traite
//     avant la coupure, et le rejouer l'enregistrerait deux fois.
//   - Si l'API ne revient pas, l'erreur porte un message clair, dans la
//     langue de l'ecran : « La plateforme se met a jour… ». Les ecrans qui
//     affichent `error.error` le montrent tel quel.
import { inject } from '@angular/core';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, retry, throwError, timer } from 'rxjs';

import { I18nService } from '../../shared/services/i18n.service';

export const CODE_MISE_A_JOUR = 'MISE_A_JOUR';

/** Les attentes avant chaque nouvel essai d'une lecture. */
export const ATTENTES_MISE_A_JOUR_MS: readonly number[] = [5_000, 10_000, 15_000];

const METHODES_RELUES = new Set(['GET', 'HEAD']);

/**
 * L'API ne repond pas : nginx le dit par un 502, avec le code `MISE_A_JOUR`
 * (ou une page sans message, d'un autre relais).
 *
 * **L'API elle-meme repond parfois 502**, avec son propre message (« La
 * passerelle de paiement a refuse la demande ») : celui-la est vrai, on le
 * garde tel quel et on ne rejoue rien.
 */
export function estMiseAJour(erreur: unknown): erreur is HttpErrorResponse {
  if (!(erreur instanceof HttpErrorResponse) || erreur.status !== 502) return false;
  const corps = erreur.error as { error?: unknown; code?: unknown } | null;
  const messageDeLApi = typeof corps === 'object' && corps !== null
    && typeof corps.error === 'string' && corps.code !== CODE_MISE_A_JOUR;
  return !messageDeLApi;
}

export const miseAJourInterceptor: HttpInterceptorFn = (req, next) => {
  const i18n = inject(I18nService);
  const essais = METHODES_RELUES.has(req.method) ? ATTENTES_MISE_A_JOUR_MS.length : 0;

  return next(req).pipe(
    retry({
      count: essais,
      delay: (erreur: unknown, essai: number) =>
        estMiseAJour(erreur) ? timer(ATTENTES_MISE_A_JOUR_MS[essai - 1]!) : throwError(() => erreur),
    }),
    catchError((erreur: unknown) => {
      if (!estMiseAJour(erreur)) return throwError(() => erreur);
      return throwError(() => new HttpErrorResponse({
        error: { success: false, code: CODE_MISE_A_JOUR, error: i18n.t('COMMON.MISE_A_JOUR') },
        headers: erreur.headers,
        status: erreur.status,
        statusText: erreur.statusText,
        url: erreur.url ?? undefined,
      }));
    }),
  );
};
