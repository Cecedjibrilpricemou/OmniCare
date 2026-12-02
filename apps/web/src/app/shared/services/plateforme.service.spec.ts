// L'icone de l'onglet et celle de l'ecran d'accueil suivent le logo
// televerse par le super-admin, comme le nom et le logo des barres laterales.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Title } from '@angular/platform-browser';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { IDENTITE_PAR_DEFAUT, PlateformeService, RELANCES_MS } from './plateforme.service';
import { ApiService } from '../../core/services/api.service';
import { urlMedia } from '../utils/url-media';

describe('PlateformeService : icones du navigateur', () => {
  let service: PlateformeService;
  let doc: Document;

  const icone = (rel: string) => doc.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: ApiService, useValue: {} },
        { provide: Title, useValue: { setTitle() {} } },
      ],
    });
    doc = TestBed.inject(DOCUMENT);
    doc.head.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((l) => l.remove());
    // Ce que pose index.html.
    const favicon = doc.createElement('link');
    favicon.rel = 'icon';
    favicon.href = 'favicon.ico';
    doc.head.appendChild(favicon);
    service = TestBed.inject(PlateformeService);
  });

  it('prend le logo téléversé pour l’onglet et l’écran d’accueil', () => {
    service.appliquer({ ...IDENTITE_PAR_DEFAUT, nom: 'Lead Health', logoUrl: 'https://cdn.example.org/logo.png' });
    expect(icone('icon')?.getAttribute('href')).toBe('https://cdn.example.org/logo.png');
    expect(icone('icon')?.type).toBe('');
    expect(icone('apple-touch-icon')?.getAttribute('href')).toBe('https://cdn.example.org/logo.png');
    expect(doc.head.querySelectorAll('link[rel="icon"]').length).toBe(1);
  });

  it('revient à l’icône d’origine quand le logo est retiré', () => {
    service.appliquer({ ...IDENTITE_PAR_DEFAUT, logoUrl: '/uploads/logo.png' });
    service.appliquer({ ...IDENTITE_PAR_DEFAUT, logoUrl: '' });
    expect(icone('icon')?.getAttribute('href')).toBe('favicon.ico');
    expect(icone('apple-touch-icon')).toBeNull();
  });

  it('cherche un logo téléversé (chemin /uploads/...) chez l’API, pour la marque comme pour l’onglet', () => {
    service.appliquer({ ...IDENTITE_PAR_DEFAUT, logoUrl: '/uploads/logos/logo-1.png' });
    const attendu = urlMedia('/uploads/logos/logo-1.png');
    expect(attendu).toMatch(/^https?:\/\/[^/]+:3000\/uploads\/logos\/logo-1\.png$/);
    expect(service.logoUrl()).toBe(attendu);
    expect(icone('icon')?.getAttribute('href')).toBe(attendu);
    // L'identite garde le chemin : c'est lui que les parametres renvoient.
    expect(service.identite().logoUrl).toBe('/uploads/logos/logo-1.png');
  });

  it('l onglet porte toujours le nom et le logo de la plateforme', () => {
    const espion = vi.spyOn(TestBed.inject(Title), 'setTitle');
    service.appliquer({ ...IDENTITE_PAR_DEFAUT, nom: 'OmniCare', logoUrl: 'https://cdn.example.org/logo.png' });
    expect(espion).toHaveBeenLastCalledWith('OmniCare');
    expect(icone('icon')?.getAttribute('href')).toBe('https://cdn.example.org/logo.png');
    expect(icone('apple-touch-icon')?.getAttribute('href')).toBe('https://cdn.example.org/logo.png');
  });

  it('ne touche à rien sans logo', () => {
    service.appliquer({ ...IDENTITE_PAR_DEFAUT, logoUrl: '   ' });
    expect(icone('icon')?.getAttribute('href')).toBe('favicon.ico');
    expect(icone('apple-touch-icon')).toBeNull();
  });
});

// Une page ouverte pendant que l'API redemarre (un deploiement) affichait
// « Plateforme », sans logo, jusqu'au rechargement (constate le 2026-11-23).
describe('PlateformeService : API absente au demarrage', () => {
  const PUBLICS = { ...IDENTITE_PAR_DEFAUT, nom: 'OmniCare', logoUrl: '/uploads/logos/logo.png' };
  let get: ReturnType<typeof vi.fn>;

  function creer() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: ApiService, useValue: { get } },
        { provide: Title, useValue: { setTitle() {} } },
      ],
    });
    return TestBed.inject(PlateformeService);
  }

  beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

  it('garde la derniere identite lue', async () => {
    get = vi.fn(() => of({ success: true, data: PUBLICS }));
    await creer().charger();
    expect(JSON.parse(localStorage.getItem('bb-plateforme')!).nom).toBe('OmniCare');
  });

  it("API absente : reprend la derniere identite connue, puis relance l'API sans bloquer", async () => {
    localStorage.setItem('bb-plateforme', JSON.stringify(PUBLICS));
    get = vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('502')))
      .mockReturnValueOnce(throwError(() => new Error('502')))
      .mockReturnValue(of({ success: true, data: { ...PUBLICS, nom: 'OmniCare Guinee' } }));
    const service = creer();

    await service.charger();
    expect(service.nom()).toBe('OmniCare');
    expect(get).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(RELANCES_MS[0]);
    expect(get).toHaveBeenCalledTimes(2);
    expect(service.nom()).toBe('OmniCare');

    await vi.advanceTimersByTimeAsync(RELANCES_MS[1]);
    expect(get).toHaveBeenCalledTimes(3);
    expect(service.nom()).toBe('OmniCare Guinee');

    // Plus de relance une fois l'API revenue
    await vi.advanceTimersByTimeAsync(RELANCES_MS[2] * 2);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('sans memoire ni API : les valeurs de repli, et trois relances au plus', async () => {
    get = vi.fn(() => throwError(() => new Error('502')));
    const service = creer();
    await service.charger();
    expect(service.nom()).toBe(IDENTITE_PAR_DEFAUT.nom);
    await vi.advanceTimersByTimeAsync(RELANCES_MS.reduce((a, b) => a + b, 0) * 2);
    expect(get).toHaveBeenCalledTimes(1 + RELANCES_MS.length);
  });

  it('une memoire abimee est ignoree', async () => {
    localStorage.setItem('bb-plateforme', '{pas du json');
    get = vi.fn(() => throwError(() => new Error('502')));
    const service = creer();
    await service.charger();
    expect(service.nom()).toBe(IDENTITE_PAR_DEFAUT.nom);
  });
});
