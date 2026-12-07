// core/services/compteur-visites.service.ts — le compteur de visites.
//
// Decision du 2026-12-07 : a chaque page ouverte, un signal sans contenu part
// vers le serveur, qui ne garde qu'un compteur du jour. Ni cookie, ni outil
// exterieur, ni identifiant tire de l'appareil : la page n'envoie rien.
//
// Le back-office ne se compte pas : ses pages vues ne sont pas des visites de
// la plateforme.
import { Injectable, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { ApiService } from './api.service';
import { ESPACE_APPLICATION, type EspaceApplication } from '../espace/espace-application';

/** Cette page compte-t-elle comme une visite de la plateforme ? */
export function pageComptee(espace: EspaceApplication, adresse: string): boolean {
  if (espace === 'admin') return false;
  // La V1 sert aussi l'administration, sous /admin.
  return !(espace === 'v1' && /^\/admin(\/|\?|#|$)/.test(adresse));
}

@Injectable({ providedIn: 'root' })
export class CompteurVisitesService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly espace = inject(ESPACE_APPLICATION);
  private demarre = false;

  demarrer(): void {
    if (this.demarre || this.espace === 'admin') return;
    this.demarre = true;
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        if (!pageComptee(this.espace, e.urlAfterRedirects)) return;
        // Un compteur qui ne repond pas ne doit rien gener : on n'attend rien.
        this.api.post('/visites', {}).subscribe({ error: () => undefined });
      });
  }
}
