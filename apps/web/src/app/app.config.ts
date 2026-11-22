// app.config.ts — la V1 : toutes les routes, tous les roles, jusqu'a la bascule.
import type { ApplicationConfig } from '@angular/core';
import { routes } from './app.routes';
import { configurationApplication } from './configuration-application';

export const appConfig: ApplicationConfig = configurationApplication(routes, 'v1');
