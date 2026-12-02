// Le suivi du trajet (EF-10-10) : la carte montre le livreur, la pharmacie et
// le domicile ; le livreur se deplace sans que la carte soit refaite.
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { SuiviTrajetView } from '@baobaoheath/shared-types';

import { SuiviTrajetComponent, distanceMetres } from './suivi-trajet.component';
import { CourseService } from '../../../../core/services/course.service';

const mocks = vi.hoisted(() => {
  const carte = { setView: vi.fn(), fitBounds: vi.fn(), remove: vi.fn() };
  const marqueurs: { setLatLng: ReturnType<typeof vi.fn>; addTo: ReturnType<typeof vi.fn> }[] = [];
  return {
    carte,
    marqueurs,
    map: vi.fn(() => carte),
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    marker: vi.fn(() => {
      const m = { setLatLng: vi.fn(), addTo: vi.fn() };
      m.addTo.mockReturnValue(m);
      marqueurs.push(m);
      return m;
    }),
    divIcon: vi.fn(() => ({})),
    latLng: vi.fn((latitude: number, longitude: number) => ({ latitude, longitude })),
    latLngBounds: vi.fn((points: unknown[]) => points),
  };
});
vi.mock('leaflet', () => mocks);

const SUIVI: SuiviTrajetView = {
  idCourse: 'co-1', statut: 'EN_COURS', livreur: { prenom: 'Ibrahima' },
  position: { latitude: 9.6, longitude: -13.6, le: '2026-12-02T10:02:00.000Z' },
  pharmacie: { nom: 'Pharmacie Kipé', latitude: 9.62, longitude: -13.62 },
  destination: { latitude: 9.61, longitude: -13.6 },
  livraisonSouhaiteeA: null,
};

async function monter(reponses: SuiviTrajetView[]) {
  const suivi = vi.fn();
  for (const r of reponses) suivi.mockReturnValueOnce(of({ success: true, data: r }));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [SuiviTrajetComponent],
    providers: [provideZonelessChangeDetection(), { provide: CourseService, useValue: { suivi } }],
  });
  const fixture = TestBed.createComponent(SuiviTrajetComponent);
  fixture.componentRef.setInput('idCourse', 'co-1');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, suivi };
}

describe('suivi du trajet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.marqueurs.length = 0;
  });

  it('dit la distance et l heure de la derniere position, et pose les trois points', async () => {
    const { el, suivi } = await monter([SUIVI]);
    expect(suivi).toHaveBeenCalledWith('co-1');
    const etat = el.querySelector('[data-role="etat"]')!.textContent!;
    expect(etat).toContain('Ibrahima');
    expect(etat).toContain('1,1 km');
    expect(etat).toContain('10 h 02');
    expect(mocks.marker).toHaveBeenCalledTimes(3);
    expect(mocks.carte.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('le livreur se deplace : son point bouge, la carte n est pas refaite', async () => {
    const { c, fixture } = await monter([SUIVI, { ...SUIVI, position: { latitude: 9.605, longitude: -13.6, le: '2026-12-02T10:03:00.000Z' } }]);
    c.lire();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(mocks.map).toHaveBeenCalledTimes(1);
    expect(mocks.marker).toHaveBeenCalledTimes(3);
    expect(mocks.marqueurs.at(-1)!.setLatLng).toHaveBeenCalledWith([9.605, -13.6]);
    expect(mocks.carte.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('sans position, la carte attend le livreur et le dit', async () => {
    const { el } = await monter([{ ...SUIVI, position: null }]);
    expect(el.querySelector('[data-role="etat"]')!.textContent).toContain('pas encore partagé');
    expect(mocks.marker).toHaveBeenCalledTimes(2);
  });

  it('distance a vol d oiseau', () => {
    expect(Math.round(distanceMetres({ latitude: 9.6, longitude: -13.6 }, { latitude: 9.61, longitude: -13.6 }))).toBe(1112);
  });
});
