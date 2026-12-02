// Une nouvelle version deployee s'applique d'elle-meme, sans couper une saisie.
import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { vi } from 'vitest';

import { MiseAJourApplicationService } from './mise-a-jour-application.service';

function monter(actif = true, surPageIntrouvable = false) {
  const versions = new Subject<VersionEvent>();
  const evenements = new Subject<unknown>();
  const location = { reload: vi.fn(), assign: vi.fn() };
  const document = { location, querySelector: (s: string) => (surPageIntrouvable && s === 'app-not-found' ? {} : null) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: SwUpdate, useValue: { isEnabled: actif, versionUpdates: versions, unrecoverable: new Subject() } },
      { provide: Router, useValue: { events: evenements } },
      { provide: DOCUMENT, useValue: document },
    ],
  });
  TestBed.inject(MiseAJourApplicationService).demarrer();
  const prete = () => versions.next({ type: 'VERSION_READY' } as VersionEvent);
  const naviguer = (url: string) => evenements.next(new NavigationStart(1, url));
  return { location, prete, naviguer };
}

describe('mise a jour de l application', () => {
  it('rien ne recharge tant qu aucune version n est prete', () => {
    const { location, naviguer } = monter();
    naviguer('/patient/commandes');
    expect(location.assign).not.toHaveBeenCalled();
    expect(location.reload).not.toHaveBeenCalled();
  });

  it('une version prete : la page suivante se charge en entier, pas l ecran en cours', () => {
    const { location, prete, naviguer } = monter();
    prete();
    expect(location.reload).not.toHaveBeenCalled();
    naviguer('/cliniques-laboratoires');
    expect(location.assign).toHaveBeenCalledWith('/cliniques-laboratoires');
  });

  it('sur la page introuvable, on recharge tout de suite', () => {
    const { location, prete } = monter(true, true);
    prete();
    expect(location.reload).toHaveBeenCalled();
  });

  it('sans service worker (developpement), rien', () => {
    const { location, prete, naviguer } = monter(false);
    prete();
    naviguer('/x');
    expect(location.assign).not.toHaveBeenCalled();
  });
});
