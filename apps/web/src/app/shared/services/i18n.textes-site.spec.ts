// Les textes changes par le super-admin (2026-12-12) passent avant ceux du
// code, sur tous les ecrans ; ils arrivent avec les parametres publics.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { of } from 'rxjs';
import { I18nService } from './i18n.service';
import { PlateformeService } from './plateforme.service';
import { ApiService } from '../../core/services/api.service';

const CLE = 'PATIENT.RDV.TELE.STOP_APPELER';

describe('I18nService : les textes du super-admin', () => {
  let i18n: I18nService;

  beforeEach(() => {
    localStorage.setItem('bb-lang', 'fr');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });

  it('sans changement, le texte du code ; avec, celui du super-admin, valeurs comprises', () => {
    expect(i18n.t(CLE, { numero: '117' })).toBe('Appeler le 117');
    i18n.appliquerTextes({ fr: { [CLE]: 'Appelez vite le {{numero}}' }, en: {} });
    expect(i18n.t(CLE, { numero: '117' })).toBe('Appelez vite le 117');
    expect(i18n.origine(CLE, 'fr')).toBe('Appeler le {{numero}}');
    expect(i18n.change(CLE, 'fr')).toBe('Appelez vite le {{numero}}');
  });

  it('chaque langue a ses changements', () => {
    i18n.appliquerTextes({ fr: { [CLE]: 'Appelez le {{numero}}' }, en: {} });
    i18n.setLang('en');
    expect(i18n.t(CLE, { numero: '117' })).toBe('Call 117');
    expect(i18n.change(CLE, 'en')).toBeNull();
  });

  it('une publication s applique tout de suite ; null remet le texte du code', () => {
    i18n.remplacerTexte(CLE, 'fr', 'Composez le {{numero}}');
    expect(i18n.t(CLE, { numero: '117' })).toBe('Composez le 117');
    i18n.remplacerTexte(CLE, 'fr', null);
    expect(i18n.t(CLE, { numero: '117' })).toBe('Appeler le 117');
  });

  it('un nom inconnu reste affiche tel quel, et un nom d objet n est pas un texte', () => {
    expect(i18n.t('RIEN.DU.TOUT')).toBe('RIEN.DU.TOUT');
    expect(i18n.change('constructor', 'fr')).toBeNull();
    expect(i18n.t('PATIENT')).toBe('PATIENT');
  });

  it('la liste de tous les noms de textes du code', () => {
    const cles = i18n.toutesLesCles();
    expect(cles).toContain(CLE);
    expect(cles).toContain('PUBLIC.FAQ.CARE.Q2.ANSWER');
    expect(cles.length).toBeGreaterThan(5000);
    expect(cles.every((c) => typeof i18n.origine(c, 'fr') === 'string')).toBe(true);
  });
});

describe('PlateformeService : les textes arrivent avec les parametres publics', () => {
  it('au demarrage, les textes en service sont appliques', async () => {
    localStorage.setItem('bb-lang', 'fr');
    localStorage.removeItem('bb-plateforme');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: Title, useValue: { setTitle() {} } },
        {
          provide: ApiService, useValue: {
            get: () => of({ success: true, data: {
              nom: 'OmniCare', nomCourt: 'OC', logoUrl: '', copyright: '', visuels: null,
              textes: { fr: { 'PUBLIC.FAQ.CARE.Q2.QUESTION': 'Une consultation par vidéo ?' }, en: {} },
            } }),
          },
        },
      ],
    });
    await TestBed.inject(PlateformeService).charger();
    expect(TestBed.inject(I18nService).t('PUBLIC.FAQ.CARE.Q2.QUESTION')).toBe('Une consultation par vidéo ?');
  });
});
