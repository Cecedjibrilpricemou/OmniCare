// « Continuer avec Google » (2026-12-30) : un lien vers l'API, et les
// messages des codes que l'API renvoie dans `?google=`.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { vi } from 'vitest';

import { BoutonGoogleComponent, cleMessageGoogle, URL_GOOGLE } from './bouton-google.component';
import { I18nService } from '../../services/i18n.service';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const lire = (langue: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${langue}.json`), 'utf8'));
const fr = lire('fr');
const en = lire('en');

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
  toggle = vi.fn();
  setLang = vi.fn();
}

describe('BoutonGoogleComponent', () => {
  it('est un lien vers le depart Google de l API', async () => {
    TestBed.configureTestingModule({
      imports: [BoutonGoogleComponent],
      providers: [provideZonelessChangeDetection(), { provide: I18nService, useClass: I18nMaquette }],
    });
    const f = TestBed.createComponent(BoutonGoogleComponent);
    await f.whenStable();
    const lien = (f.nativeElement as HTMLElement).querySelector('a[data-test="bouton-google"]') as HTMLAnchorElement;
    expect(lien.getAttribute('href')).toBe(URL_GOOGLE);
    expect(URL_GOOGLE.endsWith('/auth/google/redirection')).toBe(true);
    expect(lien.textContent).toContain('AUTH.GOOGLE.CONTINUER');
  });

  it('donne une phrase a chaque code connu, rien aux autres', () => {
    for (const code of ['indisponible', 'annule', 'expire', 'echec', 'email_non_verifie', 'compte_existe', 'compte_indisponible', 'deja_lie']) {
      const cle = cleMessageGoogle(code);
      expect(cle).toMatch(/^AUTH\.GOOGLE\.ERR_/);
      const nom = cle!.split('.')[2];
      expect((fr as { AUTH: { GOOGLE: Record<string, string> } }).AUTH.GOOGLE[nom]).toBeTruthy();
      expect((en as { AUTH: { GOOGLE: Record<string, string> } }).AUTH.GOOGLE[nom]).toBeTruthy();
    }
    expect(cleMessageGoogle('connecte')).toBeNull();
    expect(cleMessageGoogle('toString')).toBeNull();
    expect(cleMessageGoogle(null)).toBeNull();
  });
});
