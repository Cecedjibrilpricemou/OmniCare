// Les peremptions partent du delai de l'officine (lot B des parametres, 2026-12-15).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';

import { PeremptionsComponent } from './peremptions.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter(delai: number | 'echec') {
  const pharma = {
    seuilsStock: vi.fn(() => delai === 'echec'
      ? throwError(() => ({ status: 500 }))
      : of({ success: true, data: { seuilAlerteDefaut: 10, delaiPeremptionJours: delai, margeDefautPct: 15, nbProduits: 3, modifiable: false } })),
    getPeremptions: vi.fn(() => of({ success: true, data: [] })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PeremptionsComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: pharma },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(PeremptionsComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, pharma };
}

describe('l horizon des peremptions', () => {
  it('part du delai choisi par le titulaire, ajoute aux choix courants', () => {
    const { c, pharma } = monter(45);
    expect(pharma.getPeremptions).toHaveBeenCalledWith(45);
    expect(c.jours()).toBe(45);
    expect(c.horizons()).toEqual([30, 45, 60, 90, 180]);
  });

  it('un delai deja dans la liste n y figure qu une fois', () => {
    const { c } = monter(60);
    expect(c.horizons()).toEqual([30, 60, 90, 180]);
  });

  it('les seuils illisibles : la page s ouvre quand meme, a 90 jours', () => {
    const { c, pharma } = monter('echec');
    expect(pharma.getPeremptions).toHaveBeenCalledWith(90);
    expect(c.horizons()).toEqual([30, 60, 90, 180]);
  });
});
