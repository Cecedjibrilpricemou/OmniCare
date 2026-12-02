// core/services/mise-a-jour-application.service.ts
// Une nouvelle version deployee s'applique d'elle-meme (2026-12-02).
//
// **Le probleme.** Le service worker garde l'application dans le navigateur,
// pour qu'elle se charge sans reseau. Apres un deploiement, il telecharge la
// nouvelle version en arriere-plan, mais continue de servir l'ancienne tant
// qu'on ne recharge pas. Une page ajoutee la veille s'affichait donc
// « introuvable » : l'ancienne version ne connaissait pas son adresse.
//
// **Ce qu'on fait.** Des que la nouvelle version est prete :
//   - au prochain changement de page, on charge la page voulue en entier,
//     donc dans la nouvelle version ; rien n'est perdu, on quittait l'ecran ;
//   - si l'on est sur la page « introuvable », on recharge tout de suite :
//     c'est peut-etre une adresse que seule la nouvelle version connait.
// Jamais de rechargement au milieu d'une saisie.
import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { filter } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class MiseAJourApplicationService {
  private readonly sw = inject(SwUpdate);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private versionPrete = false;

  demarrer(): void {
    if (!this.sw.isEnabled) return;

    this.sw.versionUpdates.pipe(filter((e) => e.type === 'VERSION_READY')).subscribe(() => {
      this.versionPrete = true;
      if (this.document.querySelector('app-not-found')) this.document.location.reload();
    });

    // Le cache du navigateur est abime : seul un rechargement le repare.
    this.sw.unrecoverable.subscribe(() => this.document.location.reload());

    this.router.events.pipe(filter((e): e is NavigationStart => e instanceof NavigationStart)).subscribe((e) => {
      if (this.versionPrete) this.document.location.assign(e.url);
    });
  }
}
