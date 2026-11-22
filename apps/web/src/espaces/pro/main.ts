// espaces/pro/main.ts — le point d'entree de l'espace professionnel.
import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from '../../app/app';
import { configurationApplication } from '../../app/configuration-application';
import { ROUTES_ESPACE_PRO } from './routes';

bootstrapApplication(AppComponent, configurationApplication(ROUTES_ESPACE_PRO, 'pro'))
  .catch((err) => console.error(err));
