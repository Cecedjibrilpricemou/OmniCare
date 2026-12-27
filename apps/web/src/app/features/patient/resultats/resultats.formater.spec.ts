// Les valeurs lues par la patiente (parcours T4, 2026-12-26) : en francais, la
// virgule decimale, comme le laborantin l'a saisie (« 5,2 », pas « 5.2 »).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';

import { ResultatsComponent } from './resultats.component';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { I18nService } from '../../../shared/services/i18n.service';

const lang = signal<'fr' | 'en'>('fr');

function composant(): ResultatsComponent {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: LaboratoireService, useValue: {} },
      { provide: ToastrService, useValue: { error: vi.fn() } },
      { provide: I18nService, useValue: { lang, t: (c: string) => c } },
    ],
  });
  return TestBed.runInInjectionContext(() => new ResultatsComponent());
}

describe('les valeurs des resultats de la patiente', () => {
  it('en francais : la virgule, une decimale, deux sous 1', () => {
    lang.set('fr');
    const c = composant();
    expect(c.formater(5.2)).toBe('5,2');
    expect(c.formater(0.45)).toBe('0,45');
    expect(c.formater(6)).toBe('6');
  });

  it('en anglais : le point', () => {
    lang.set('en');
    expect(composant().formater(5.2)).toBe('5.2');
  });
});
