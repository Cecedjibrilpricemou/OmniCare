// Les visites (2026-12-07) sur l'accueil de l'administration : trois lignes,
// trois periodes, et la phrase qui dit comment c'est compte.
import { TestBed } from '@angular/core/testing';
import { LOCALE_ID, provideZonelessChangeDetection } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import type { AudienceView } from '@baobaoheath/shared-types';

import { AnalyticsComponent } from './analytics.component';
import { AdminService } from '../../../core/services/admin.service';

// Comme l'application (configuration-application) : les dates en francais.
registerLocaleData(localeFr);

const AUDIENCE: AudienceView = {
  disponible: true,
  depuis: '2026-12-07',
  visiteurs: { aujourdHui: 120, septJours: 640, trenteJours: 2100 },
  pagesVues: { aujourdHui: 480, septJours: 2900, trenteJours: 9800 },
  comptes: { aujourdHui: 75, septJours: 300, trenteJours: 710 },
};

function monter(audience: () => Observable<unknown>) {
  const admin = {
    getChiffresPlateforme: () => of({ success: false }),
    getAudience: audience,
    getAnalyticsDashboard: () => of({ success: true, data: { kpis: {}, consultationsParStatut: [], topPathologies: [] } }),
    getAnalyticsHeatmap: () => of({ success: true, data: [] }),
    getAnalyticsAlertes: () => of({ success: true, data: [] }),
    getAnalyticsTendances: () => of({ success: true, data: [] }),
    getAnalyticsCouverture: () => of({ success: true, data: { couverture: [] } }),
    getPublicStructures: () => of({ success: true, data: [] }),
  };
  TestBed.configureTestingModule({
    imports: [AnalyticsComponent],
    providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: LOCALE_ID, useValue: 'fr' }, { provide: AdminService, useValue: admin }],
  });
  const fixture = TestBed.createComponent(AnalyticsComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const texte = (e: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('analytics : les visites', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('trois lignes, trois periodes', () => {
    const el = monter(() => of({ success: true, data: AUDIENCE }));
    const table = el.querySelector('.bb-visites__table')!;
    expect([...table.querySelectorAll('thead th')].slice(1).map(texte)).toEqual(['Aujourd’hui', '7 jours', '30 jours']);
    const lignes = [...table.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map(texte));
    expect(lignes).toEqual([
      ['Visiteurs sans compte', '120', '640', '2100'],
      ['Pages vues', '480', '2900', '9800'],
      ['Comptes connectés', '75', '300', '710'],
    ]);
  });

  it('dit comment c est compte, et depuis quand', () => {
    const el = monter(() => of({ success: true, data: AUDIENCE }));
    const note = texte(el.querySelector('.bb-visites .bb-chiffres__sub'));
    expect(note).toMatch(/sans cookie/i);
    expect(note).toContain('une fois par jour');
    expect(note).toContain('Comptées depuis le 7 décembre 2026.');
  });

  it('serveur sans compteur : le dit, sans tableau de zeros', () => {
    const el = monter(() => of({ success: true, data: { ...AUDIENCE, disponible: false, depuis: null } }));
    expect(el.querySelector('.bb-visites__table')).toBeNull();
    expect(texte(el.querySelector('.bb-visites .bb-chiffres__erreur'))).toBe('Le compteur de visites n’est pas en marche sur ce serveur.');
  });

  it('erreur : le dit, et le reste de la page s affiche', () => {
    const el = monter(() => throwError(() => new Error('reseau')));
    expect(texte(el.querySelector('.bb-visites .bb-chiffres__erreur'))).toBe('Les visites n’ont pas pu être chargées.');
    expect(el.querySelectorAll('.bb-kpi').length).toBe(5);
  });
});
