// Les actes que la compagnie retire de ses contrats (lot 5a, 2026-12-03).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';

import { ActesExclusComponent } from './actes-exclus.component';
import { ApiService } from '../../../../core/services/api.service';
import { I18nService } from '../../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter() {
  const api = {
    get: vi.fn(() => of({ success: true, data: ['IMAGERIE'] })),
    put: vi.fn((_u: string, corps: { categories: string[] }) => of({ success: true, data: corps.categories })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ActesExclusComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ActesExclusComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('les actes retires des contrats', () => {
  it('montre ce qui est deja retire, les examens compris dans la liste', () => {
    const { el } = monter();
    expect((el.querySelector('[data-categorie="IMAGERIE"]') as HTMLInputElement).checked).toBe(true);
    expect((el.querySelector('[data-categorie="CONSULTATION"]') as HTMLInputElement).checked).toBe(false);
    expect(el.querySelector('[data-categorie="EXAMEN"]')).not.toBeNull();
  });

  it('enregistre la liste complete, dans l ordre des categories', () => {
    const { c, api } = monter();
    expect(c.modifie()).toBe(false);
    c.basculer('CHIRURGIE', true);
    c.basculer('IMAGERIE', false);
    c.enregistrer();
    expect(api.put).toHaveBeenCalledWith('/assurance/moi/exclusions-actes', { categories: ['CHIRURGIE'] });
    expect(c.modifie()).toBe(false);
  });
});
