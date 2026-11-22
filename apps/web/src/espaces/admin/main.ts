// espaces/admin/main.ts — le point d'entree du back-office.
import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from '../../app/app';
import { configurationApplication } from '../../app/configuration-application';
import { ROUTES_BACK_OFFICE } from './routes';

bootstrapApplication(AppComponent, configurationApplication(ROUTES_BACK_OFFICE, 'admin'))
  .catch((err) => console.error(err));
