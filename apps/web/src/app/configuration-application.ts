// configuration-application.ts — ce que toutes les applications partagent.
//
// La V1 et les trois espaces de la V2 (docs/V2-TROIS-ESPACES.md) ne different
// que par leur table de routes et leur espace. **Ce fichier n'importe aucune
// table de routes** : un espace qui l'importe n'embarque que ses propres ecrans.
import { ApplicationConfig, provideZonelessChangeDetection, APP_INITIALIZER, LOCALE_ID, inject, isDevMode, provideAppInitializer } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';

// Dates et nombres des pipes Angular en francais (« samedi 20 septembre 2026 »,
// « 12 500 »). Sans cela, DatePipe rend en anglais americain.
registerLocaleData(localeFr);
import { provideRouter, withInMemoryScrolling, withViewTransitions, type Routes } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideToastr } from 'ngx-toastr';
import { catchError, of, switchMap } from 'rxjs';
import { ESPACE_APPLICATION, type EspaceApplication } from './core/espace/espace-application';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { miseAJourInterceptor } from './core/interceptors/mise-a-jour.interceptor';
import { AuthService } from './core/services/auth.service';
import { PlateformeService } from './shared/services/plateforme.service';
import { MiseAJourApplicationService } from './core/services/mise-a-jour-application.service';
import { CompteurVisitesService } from './core/services/compteur-visites.service';
import { ReferencementService } from './core/services/referencement.service';

// Nom, logo et coordonnees de la plateforme : lus avant le premier rendu pour
// que la marque n'apparaisse jamais avec sa valeur de repli.
function initializePlateforme() {
  const plateforme = inject(PlateformeService);
  return () => plateforme.charger();
}

function initializeAuth() {
  const auth = inject(AuthService);
  // Attempt a silent token refresh on app boot. The HttpOnly cookie is sent
  // automatically; if it's missing or expired we just leave the user unauthenticated.
  return () => auth.refreshToken().pipe(
    switchMap(() => auth.fetchCurrentUser()),
    catchError(() => of(null))
  );
}

/**
 * La configuration d'une application : la V1, ou l'un des trois espaces de
 * la V2 (docs/V2-TROIS-ESPACES.md). Seules la table de routes et l'espace
 * changent ; tout le reste est commun.
 */
export function configurationApplication(tableDeRoutes: Routes, espace: EspaceApplication): ApplicationConfig {
  return {
  providers: [
    provideZonelessChangeDetection(),
    { provide: ESPACE_APPLICATION, useValue: espace },
    { provide: LOCALE_ID, useValue: 'fr' },
    // Site public : un lien « /#how » defile jusqu'a la section depuis
    // n'importe quelle page, et chaque nouvelle page s'ouvre en haut. Les
    // espaces connectes defilent dans leur propre zone : non concernes.
    provideRouter(tableDeRoutes, withViewTransitions(), withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' })),
    // A3 : en premier, pour qu'une lecture relue repasse par l'authentification.
    provideHttpClient(withInterceptors([miseAJourInterceptor, authInterceptor])),
    { provide: APP_INITIALIZER, useFactory: initializePlateforme, multi: true },
    { provide: APP_INITIALIZER, useFactory: initializeAuth, multi: true },
    provideAnimationsAsync(),
    // Hors ligne (§4.3) : la coquille de l'application est mise en cache pour
    // se charger sans reseau. Les reponses de l'API ne le sont jamais (voir
    // ngsw-config.json). Enregistre une fois l'application stable, ou au bout
    // de 30 s, pour ne pas ralentir le premier affichage en faible debit.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    // Une nouvelle version deployee s'applique au changement de page suivant.
    provideAppInitializer(() => inject(MiseAJourApplicationService).demarrer()),
    // Le compteur de visites (2026-12-07) : un nombre par jour, rien d'autre.
    provideAppInitializer(() => inject(CompteurVisitesService).demarrer()),
    // Le titre et la description de chaque page publique, pour Google (2026-12-28).
    provideAppInitializer(() => inject(ReferencementService).demarrer()),
    provideToastr({
      positionClass: 'toast-top-right',
      preventDuplicates: true,
      timeOut: 4000
    })
  ]
  };
}
