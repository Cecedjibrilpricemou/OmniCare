// espaces/front/main.ts — le point d'entree du front-office.
import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from '../../app/app';
import { configurationApplication } from '../../app/configuration-application';
import { ROUTES_FRONT_OFFICE } from './routes';

bootstrapApplication(AppComponent, configurationApplication(ROUTES_FRONT_OFFICE, 'front'))
  .catch((err) => console.error(err));
