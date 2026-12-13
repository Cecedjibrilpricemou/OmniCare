// Les textes des ecrans, changes par le super-admin (2026-12-12).
//
// Ce que ce fichier tient :
//   - rien n'est liste avant un mot, un espace ou « seulement les changes » ;
//   - la recherche trouve un texte par les mots vus a l'ecran, sans accents ;
//   - un texte qui perd {{numero}} ne se publie pas, avec l'explication ;
//   - publier envoie le texte d'origine, et l'ecran suit tout de suite ;
//   - remettre le texte d'origine envoie une valeur vide (null) ;
//   - un texte d'origine change apres la publication est signale.
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { PublierTexteSiteDto, TexteSiteVersionView } from '@baobaoheath/shared-types';

import { TextesSiteComponent, espaceDe, normaliser } from './textes-site.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

const CLE = 'PATIENT.RDV.TELE.STOP_APPELER';

function version(o: Partial<TexteSiteVersionView> = {}): TexteSiteVersionView {
  return {
    cle: CLE, langue: 'fr', version: 1, valeur: 'Appelez le {{numero}}', origine: 'Appeler le {{numero}}',
    publieLe: '2026-12-12T10:00:00.000Z', publiePar: 'Awa Camara', ...o,
  };
}

async function monter(enService: TexteSiteVersionView[] = []) {
  localStorage.setItem('bb-lang', 'fr');
  const service = {
    textesSite: vi.fn(() => of({ success: true, data: enService })),
    historiqueTexteSite: vi.fn(() => of({ success: true, data: [version()] })),
    publierTexteSite: vi.fn((dto: PublierTexteSiteDto) => of({ success: true, data: version({ valeur: dto.valeur, version: 2 }) })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [TextesSiteComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      provideRouter([]),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: toastr },
    ],
  });
  const i18n = TestBed.inject(I18nService);
  i18n.appliquerTextes({ fr: {}, en: {} });
  for (const v of enService) if (v.valeur !== null) i18n.remplacerTexte(v.cle, v.langue, v.valeur);
  const fixture = TestBed.createComponent(TextesSiteComponent);
  const el = fixture.nativeElement as HTMLElement;
  const rendre = async () => { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
  await rendre();
  const chercher = async (q: string) => {
    const champ = el.querySelector<HTMLInputElement>('[data-role="recherche"]')!;
    champ.value = q;
    champ.dispatchEvent(new Event('input'));
    await rendre();
  };
  const ouvrir = async (cle: string) => {
    el.querySelector<HTMLButtonElement>(`[data-cle="${cle}"] .bb-txt__entete`)!.click();
    await rendre();
  };
  const ecrire = async (lang: string, texte: string) => {
    const zone = el.querySelector<HTMLTextAreaElement>(`[data-role="brouillon-${lang}"]`)!;
    zone.value = texte;
    zone.dispatchEvent(new Event('input'));
    await rendre();
  };
  const bouton = (lang: string, action: string) =>
    el.querySelector<HTMLButtonElement>(`[data-langue="${lang}"] [data-action="${action}"]`);
  return { fixture, el, c: fixture.componentInstance, service, toastr, i18n, rendre, chercher, ouvrir, ecrire, bouton };
}

describe('les textes du site (super-admin)', () => {
  it('rien n est liste avant un mot, un espace ou « seulement les changes »', async () => {
    const { el, service } = await monter();
    expect(service.textesSite).toHaveBeenCalled();
    expect(el.querySelector('[data-etat="attente"]')).not.toBeNull();
    expect(el.querySelectorAll('[data-cle]').length).toBe(0);
  });

  it('la recherche trouve un texte par les mots vus a l ecran, sans se soucier des accents', async () => {
    const { el, chercher, i18n } = await monter();
    // Trois mots du texte d'origine, ecrits sans accents ni majuscules.
    const mots = normaliser(i18n.origine('PUBLIC.FAQ.CARE.Q2.ANSWER', 'fr')!).split(/[^a-z]+/).filter((m) => m.length > 4).slice(0, 3);
    expect(mots.length).toBe(3);
    await chercher(mots.join(' ').toUpperCase());
    expect(el.querySelector('[data-cle="PUBLIC.FAQ.CARE.Q2.ANSWER"]')).not.toBeNull();
    await chercher('zzzz introuvable');
    expect(el.querySelector('[data-etat="aucun"]')).not.toBeNull();
  });

  it('les textes deja changes se retrouvent d une case, avec leur badge', async () => {
    const { el, rendre } = await monter([version()]);
    el.querySelector<HTMLInputElement>('[data-role="changes"]')!.click();
    await rendre();
    const lignes = el.querySelectorAll('[data-cle]');
    expect(lignes.length).toBe(1);
    expect(lignes[0]!.querySelector('[data-role="change"]')).not.toBeNull();
    expect(lignes[0]!.textContent).toContain('Appelez le {{numero}}');
  });

  it('un texte qui perd {{numero}} ne se publie pas, et l ecran dit pourquoi', async () => {
    const { el, chercher, ouvrir, ecrire, bouton, service } = await monter();
    await chercher('STOP_APPELER');
    await ouvrir(CLE);
    expect(el.textContent).toContain('à garder : {{numero}}');
    await ecrire('fr', 'Appeler les urgences');
    expect(el.querySelector('[data-langue="fr"] [data-erreur="VALEUR_MANQUANTE"]')?.textContent).toContain('Gardez {{numero}}');
    expect(bouton('fr', 'publier')!.disabled).toBe(true);
    bouton('fr', 'publier')!.click();
    expect(service.publierTexteSite).not.toHaveBeenCalled();
  });

  it('publier envoie le texte et celui d origine ; l ecran suit tout de suite', async () => {
    const { chercher, ouvrir, ecrire, bouton, service, i18n, toastr, el } = await monter();
    await chercher('STOP_APPELER');
    await ouvrir(CLE);
    expect(bouton('fr', 'publier')!.disabled).toBe(true);
    await ecrire('fr', '  Appelez tout de suite le {{numero}} ');
    expect(el.querySelector('[data-langue="fr"] [data-role="apercu"]')?.textContent).toContain('Appelez tout de suite');
    bouton('fr', 'publier')!.click();
    expect(service.publierTexteSite).toHaveBeenCalledWith({
      cle: CLE, langue: 'fr', valeur: 'Appelez tout de suite le {{numero}}', origine: 'Appeler le {{numero}}',
    });
    expect(i18n.t(CLE, { numero: '117' })).toBe('Appelez tout de suite le 117');
    expect(toastr.success).toHaveBeenCalled();
  });

  it('remettre le texte d origine envoie une valeur vide', async () => {
    const { chercher, ouvrir, bouton, service, i18n, rendre } = await monter([version()]);
    await chercher('STOP_APPELER');
    await ouvrir(CLE);
    expect(bouton('en', 'origine')).toBeNull();
    bouton('fr', 'origine')!.click();
    await rendre();
    expect(service.publierTexteSite).toHaveBeenCalledWith({ cle: CLE, langue: 'fr', valeur: null, origine: 'Appeler le {{numero}}' });
    expect(i18n.t(CLE, { numero: '117' })).toBe('Appeler le 117');
  });

  it('l historique se relit, et une ancienne version se reprend dans le brouillon', async () => {
    const { el, chercher, ouvrir, bouton, service, c, rendre } = await monter([version()]);
    await chercher('STOP_APPELER');
    await ouvrir(CLE);
    bouton('fr', 'historique')!.click();
    await rendre();
    expect(service.historiqueTexteSite).toHaveBeenCalledWith(CLE, 'fr');
    expect(el.querySelector('[data-langue="fr"] [data-role="historique"]')?.textContent).toContain('Awa Camara');
    c.ecrire('fr', 'autre chose');
    el.querySelector<HTMLButtonElement>('[data-langue="fr"] [data-action="reprendre"]')!.click();
    expect(c.brouillons().fr).toBe('Appelez le {{numero}}');
  });

  it('un texte d origine change depuis la publication est signale', async () => {
    const { el, chercher } = await monter([version({ origine: 'Ancien texte {{numero}}' })]);
    await chercher('STOP_APPELER');
    expect(el.querySelector(`[data-cle="${CLE}"] [data-role="origine-changee"]`)).not.toBeNull();
  });
});

// Lot B (2026-12-13) : les textes longs des pages publiques se mettent en forme.
describe('la mise en forme des textes longs', () => {
  const FAQ = 'PUBLIC.FAQ.CARE.Q2.ANSWER';

  async function ouvrirFaq() {
    const m = await monter();
    await m.chercher(FAQ);
    await m.ouvrir(FAQ);
    const zone = m.el.querySelector<HTMLTextAreaElement>('[data-role="brouillon-fr"]')!;
    const outil = (f: string) => m.el.querySelector<HTMLButtonElement>(`[data-langue="fr"] [data-format="${f}"]`)!;
    return { ...m, zone, outil };
  }

  it('la barre n apparait que pour un texte long des pages publiques', async () => {
    const { el, chercher, ouvrir } = await monter();
    await chercher('STOP_APPELER');
    await ouvrir(CLE);
    expect(el.querySelector('[role="toolbar"]')).toBeNull();
    const { el: el2 } = await ouvrirFaq();
    expect(el2.querySelectorAll('[data-langue="fr"] [data-format]').length).toBe(7);
    expect(el2.querySelector('[data-role="aide-forme"]')).not.toBeNull();
  });

  it('un bouton met la selection en gras, et l apercu montre le resultat', async () => {
    const { zone, outil, rendre, el, c } = await ouvrirFaq();
    c.ecrire('fr', 'Un mot important.');
    await rendre();
    zone.setSelectionRange(7, 16);
    outil('gras').click();
    await rendre();
    expect(c.brouillons().fr).toBe('Un mot *important*.');
    expect(el.querySelector('[data-langue="fr"] [data-role="apercu"] strong')?.textContent).toBe('important');
  });

  it('un lien sur s ajoute ; une adresse dangereuse est refusee', async () => {
    const { zone, outil, rendre, el, c } = await ouvrirFaq();
    c.ecrire('fr', 'Lire la FAQ.');
    await rendre();
    zone.setSelectionRange(5, 11);
    outil('lien').click();
    await rendre();
    const adresse = el.querySelector<HTMLInputElement>('[data-role="adresse-lien"]')!;
    adresse.value = 'javascript:alert(1)';
    adresse.dispatchEvent(new Event('input'));
    await rendre();
    el.querySelector<HTMLButtonElement>('[data-action="ajouter-lien"]')!.click();
    await rendre();
    expect(el.querySelector('[data-role="lien-refuse"]')).not.toBeNull();
    expect(c.brouillons().fr).toBe('Lire la FAQ.');
    adresse.value = '/faq';
    adresse.dispatchEvent(new Event('input'));
    await rendre();
    el.querySelector<HTMLButtonElement>('[data-action="ajouter-lien"]')!.click();
    await rendre();
    expect(c.brouillons().fr).toBe('Lire [la FAQ](/faq).');
    expect(el.querySelector('[data-langue="fr"] [data-role="apercu"] a')?.getAttribute('href')).toBe('/faq');
  });

  it('un lien ecrit a la main vers une adresse non sure bloque la publication', async () => {
    const { ecrire, el, bouton } = await ouvrirFaq();
    await ecrire('fr', 'Voir [ici](http://pirate.example).');
    expect(el.querySelector('[data-langue="fr"] [data-erreur="LIEN_INTERDIT"]')?.textContent).toContain('http://pirate.example');
    expect(bouton('fr', 'publier')!.disabled).toBe(true);
  });
});

describe('les outils de la page', () => {
  it('chaque texte est range dans un espace', () => {
    expect(espaceDe('LANDING.HERO_DESC')).toBe('ACCUEIL');
    expect(espaceDe('HOPITAL.TELE.TITLE')).toBe('CLINIQUE');
    expect(espaceDe('COMMON.SAVE')).toBe('COMMUN');
  });

  it('la recherche ignore accents et majuscules', () => {
    expect(normaliser('Téléconsultation')).toBe('teleconsultation');
  });
});
