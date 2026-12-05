// La carte des cliniques et des laboratoires (EF-11-01) : filtres, tri par
// distance, structures sans position gardees dans la liste.
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { StructureCarteView } from '@baobaoheath/shared-types';

import { CarteSoinsComponent, lienItineraire } from './carte-soins.component';
import { RechercheService } from '../../../core/services/recherche.service';

const mocks = vi.hoisted(() => {
  const carte = { setView: vi.fn(), fitBounds: vi.fn(), remove: vi.fn() };
  const couche = { addTo: vi.fn(), clearLayers: vi.fn() };
  couche.addTo.mockReturnValue(couche);
  return {
    carte,
    couche,
    map: vi.fn(() => carte),
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    layerGroup: vi.fn(() => couche),
    marker: vi.fn(() => {
      const m = { bindPopup: vi.fn(), addTo: vi.fn(), setLatLng: vi.fn() };
      m.bindPopup.mockReturnValue(m);
      m.addTo.mockReturnValue(m);
      return m;
    }),
    divIcon: vi.fn(() => ({})),
    latLng: vi.fn((latitude: number, longitude: number) => ({ latitude, longitude })),
    latLngBounds: vi.fn((points: unknown[]) => points),
  };
});
vi.mock('leaflet', () => mocks);

const SANS_HORAIRES = { ouvert: null, fermeA: null, prochaine: null };

function structure(id: string, type: StructureCarteView['type'], latitude: number | null, longitude: number | null): StructureCarteView {
  return {
    id, nom: `${type} ${id}`, type, adresse: null, commune: 'Ratoma', quartier: 'Kipé',
    telephone: '620000000', telephone2: null, email: null, latitude, longitude, ouverture: SANS_HORAIRES,
  };
}

const STRUCTURES = [
  structure('loin', 'CLINIQUE', 9.70, -13.60),
  structure('pres', 'LABORATOIRE', 9.61, -13.60),
  structure('nulle-part', 'CLINIQUE', null, null),
  structure('chu', 'CHU', 9.65, -13.60),
];

async function monter() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CarteSoinsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: RechercheService, useValue: { structuresCarte: () => of({ success: true, data: STRUCTURES }) } },
    ],
  });
  const fixture = TestBed.createComponent(CarteSoinsComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
}

describe('carte des cliniques et des laboratoires', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => { delete (navigator as { geolocation?: unknown }).geolocation; });

  it('met sur la carte les structures situees, et toutes dans la liste', async () => {
    const { el } = await monter();
    expect(mocks.marker).toHaveBeenCalledTimes(3);
    expect(el.querySelectorAll('.soins-carte')).toHaveLength(4);
    expect(el.querySelector('[data-role="sans-position"]')).not.toBeNull();
  });

  it('un filtre retire les cliniques de la carte et de la liste', async () => {
    const { fixture, el } = await monter();
    el.querySelector<HTMLButtonElement>('[data-type="CLINIQUE"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const types = [...el.querySelectorAll('.soins-carte')].map((li) => li.getAttribute('data-type'));
    expect(types).toEqual(['LABORATOIRE', 'CHU']);
    expect(mocks.couche.clearLayers).toHaveBeenCalled();
  });

  it('« autour de moi » trie par distance, sans rien envoyer au serveur', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (ok: (p: { coords: { latitude: number; longitude: number } }) => void) => ok({ coords: { latitude: 9.60, longitude: -13.60 } }) },
    });
    const { fixture, c, el } = await monter();
    c.autourDeMoi();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(c.lignes().map((l) => l.structure.id)).toEqual(['pres', 'chu', 'loin', 'nulle-part']);
    expect(el.querySelector('[data-role="distance"]')!.textContent).toContain('1,1 km');
    expect(mocks.carte.setView).toHaveBeenCalledWith([9.6, -13.6], 14);
  });

  it('la recherche trouve sans accents', async () => {
    const { c } = await monter();
    c.q.set('kipe');
    expect(c.lignes()).toHaveLength(4);
    c.q.set('pres');
    expect(c.lignes().map((l) => l.structure.id)).toEqual(['pres']);
  });

  it('hopitaux et centres : un 3e filtre, un losange, et le libelle du type', async () => {
    const { fixture, el } = await monter();
    const chu = el.querySelector('.soins-carte[data-type="CHU"]')!;
    expect(chu.getAttribute('data-groupe')).toBe('hopital');
    expect(chu.querySelector('.carte-soins__point--hopital')).not.toBeNull();
    expect(el.querySelector('[data-type="HOPITAL"]')!.textContent).toContain('1');
    el.querySelector<HTMLButtonElement>('[data-type="HOPITAL"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.soins-carte[data-type="CHU"]')).toBeNull();
  });

  it('l itineraire s ouvre dans les cartes du telephone', () => {
    expect(lienItineraire({ latitude: 9.61, longitude: -13.6 })).toBe('https://www.google.com/maps/dir/?api=1&destination=9.61,-13.6');
  });
});
