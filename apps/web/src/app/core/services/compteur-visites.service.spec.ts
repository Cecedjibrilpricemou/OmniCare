// Le compteur de visites (2026-12-07) : un signal vide a chaque page ouverte,
// jamais depuis le back-office, et jamais une erreur pour la personne.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { Subject, throwError, of } from 'rxjs';
import { vi } from 'vitest';

import { CompteurVisitesService, pageComptee } from './compteur-visites.service';
import { ApiService } from './api.service';
import { ESPACE_APPLICATION, type EspaceApplication } from '../espace/espace-application';

function monter(espace: EspaceApplication, reponse: () => unknown = () => of(null)) {
  const evenements = new Subject<unknown>();
  const api = { post: vi.fn(reponse) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: Router, useValue: { events: evenements } },
      { provide: ApiService, useValue: api },
      { provide: ESPACE_APPLICATION, useValue: espace },
    ],
  });
  const compteur = TestBed.inject(CompteurVisitesService);
  compteur.demarrer();
  const ouvrir = (url: string) => evenements.next(new NavigationEnd(1, url, url));
  return { api, ouvrir, evenements, compteur };
}

describe('compteur de visites', () => {
  it('une page ouverte : un signal vide vers le serveur', () => {
    const { api, ouvrir } = monter('front');
    ouvrir('/');
    ouvrir('/pharmacies');
    expect(api.post.mock.calls).toEqual([['/visites', {}], ['/visites', {}]]);
  });

  it('compte une page arrivee, pas une navigation commencee', () => {
    const { api, evenements } = monter('front');
    evenements.next(new NavigationStart(1, '/'));
    expect(api.post).not.toHaveBeenCalled();
  });

  it('le back-office ne se compte pas, ni l administration dans la V1', () => {
    const admin = monter('admin');
    admin.ouvrir('/analytics');
    expect(admin.api.post).not.toHaveBeenCalled();

    const v1 = monter('v1');
    v1.ouvrir('/admin/analytics');
    v1.ouvrir('/patient/accueil');
    expect(v1.api.post).toHaveBeenCalledTimes(1);
  });

  it('demarrer deux fois ne compte pas deux fois', () => {
    const { api, ouvrir, compteur } = monter('pro');
    compteur.demarrer();
    ouvrir('/medecin');
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('un serveur qui ne repond pas ne gene personne', () => {
    const { ouvrir } = monter('front', () => throwError(() => new Error('hors ligne')));
    expect(() => ouvrir('/')).not.toThrow();
  });

  it('quelles pages comptent', () => {
    expect(pageComptee('front', '/')).toBe(true);
    expect(pageComptee('pro', '/pharmacien')).toBe(true);
    expect(pageComptee('admin', '/analytics')).toBe(false);
    expect(pageComptee('v1', '/admin')).toBe(false);
    expect(pageComptee('v1', '/admin?x=1')).toBe(false);
    expect(pageComptee('v1', '/administration-du-site')).toBe(true);
  });
});
