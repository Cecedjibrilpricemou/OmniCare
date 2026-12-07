// La plateforme en chiffres (decision du 2026-12-07) : en haut de l'accueil de
// l'administration, deux colonnes - les personnes, les structures. Le total,
// les arrivees du mois, les demandes en attente ; aucun nom.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import type { ChiffrePlateformeView, ChiffresPlateformeView } from '@baobaoheath/shared-types';

import { AnalyticsComponent } from './analytics.component';
import { AdminService } from '../../../core/services/admin.service';

const n = (total: number, ceMois = 0, enAttente: number | null = null): ChiffrePlateformeView => ({ total, ceMois, enAttente });

const CHIFFRES: ChiffresPlateformeView = {
  personnes: { patients: n(1240, 85), praticiens: n(52, 3), soignants: n(310, 12), livreurs: n(41, 6, 3), agentsAssurance: n(9) },
  structures: { pharmacies: n(64, 4, 2), cliniques: n(18, 1), hopitaux: n(11), centres: n(120, 0, 5), laboratoires: n(7), assurances: n(4) },
};

function monter(chiffres: () => Observable<unknown>) {
  const admin = {
    getChiffresPlateforme: chiffres,
    getAudience: () => of({ success: false }),
    getAnalyticsDashboard: () => of({ success: true, data: { kpis: {}, consultationsParStatut: [], topPathologies: [] } }),
    getAnalyticsHeatmap: () => of({ success: true, data: [] }),
    getAnalyticsAlertes: () => of({ success: true, data: [] }),
    getAnalyticsTendances: () => of({ success: true, data: [] }),
    getAnalyticsCouverture: () => of({ success: true, data: { couverture: [] } }),
    getPublicStructures: () => of({ success: true, data: [] }),
  };
  TestBed.configureTestingModule({
    imports: [AnalyticsComponent],
    providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: AdminService, useValue: admin }],
  });
  const fixture = TestBed.createComponent(AnalyticsComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const texte = (e: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('analytics : la plateforme en chiffres', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('montre deux colonnes, cinq genres de personnes et six de structures, dans l ordre valide', () => {
    const el = monter(() => of({ success: true, data: CHIFFRES }));
    const cols = [...el.querySelectorAll('.bb-chiffres__col')];
    expect(cols.map((c) => texte(c.querySelector('.bb-chiffres__col-title')))).toEqual(['Les personnes', 'Les structures']);
    const libelles = (c: Element) => [...c.querySelectorAll('.bb-chiffres__label')].map(texte);
    expect(libelles(cols[0])).toEqual(['Patients inscrits', 'Médecins et sages-femmes', 'Infirmiers et agents de santé', 'Livreurs (motards)', 'Agents d’assurance']);
    expect(libelles(cols[1])).toEqual(['Pharmacies', 'Cliniques', 'Hôpitaux (CHU, régionaux, préfectoraux)', 'Centres et postes de santé', 'Laboratoires', 'Assurances']);
  });

  it('chaque ligne : le total, les arrivees du mois, et les demandes en attente quand il y en a', () => {
    const el = monter(() => of({ success: true, data: CHIFFRES }));
    const lignes = [...el.querySelectorAll('.bb-chiffres__row')];
    const ligne = (libelle: string) => lignes.find((l) => texte(l.querySelector('.bb-chiffres__label')) === libelle)!;

    expect(texte(ligne('Patients inscrits').querySelector('.bb-chiffres__total'))).toBe('1240');
    expect(texte(ligne('Patients inscrits').querySelector('.bb-chiffres__meta'))).toBe('+ 85 ce mois');
    expect(ligne('Patients inscrits').querySelector('.bb-chiffres__attente')).toBeNull();

    expect(texte(ligne('Livreurs (motards)').querySelector('.bb-chiffres__attente'))).toBe('3 en attente');
    expect(texte(ligne('Pharmacies').querySelector('.bb-chiffres__attente'))).toBe('2 en attente');
    // Zero demande : rien a signaler.
    expect(ligne('Laboratoires').querySelector('.bb-chiffres__attente')).toBeNull();
  });

  it('dit que ce sont des chiffres du pays entier, sans nom', () => {
    const el = monter(() => of({ success: true, data: CHIFFRES }));
    expect(texte(el.querySelector('.bb-chiffres__sub'))).toMatch(/tout le pays.*aucun nom/i);
  });

  it('dit clairement quand les chiffres n ont pas pu venir, sans casser la page', () => {
    const el = monter(() => throwError(() => new Error('reseau')));
    expect(el.querySelector('.bb-chiffres__cols')).toBeNull();
    expect(texte(el.querySelector('.bb-chiffres__erreur'))).toBe('Les chiffres n’ont pas pu être chargés.');
    expect(el.querySelectorAll('.bb-kpi').length).toBe(5);
  });
});
