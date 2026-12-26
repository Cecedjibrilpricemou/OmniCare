// Les seuils du stock de l'officine (lot B des parametres, 2026-12-15).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { SeuilsStockView } from '@baobaoheath/shared-types';

import { SeuilsStockComponent } from './seuils-stock.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter(vue: SeuilsStockView) {
  const pharma = {
    seuilsStock: vi.fn(() => of({ success: true, data: vue })),
    enregistrerSeuilsStock: vi.fn((dto: { seuilAlerteDefaut: number; delaiPeremptionJours: number; margeDefautPct?: number }) =>
      of({ success: true, data: { ...vue, ...dto } })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [SeuilsStockComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: pharma },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(SeuilsStockComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, pharma, toastr };
}

const TITULAIRE: SeuilsStockView = { seuilAlerteDefaut: 10, delaiPeremptionJours: 90, margeDefautPct: 20, nbProduits: 42, modifiable: true };

describe('les seuils du stock', () => {
  it('le titulaire enregistre ses seuils, sans toucher aux produits par defaut', () => {
    const { c, pharma, toastr } = monter(TITULAIRE);
    c.seuil.set(5);
    c.delai.set(30);
    c.enregistrer();
    expect(pharma.enregistrerSeuilsStock).toHaveBeenCalledWith({ seuilAlerteDefaut: 5, delaiPeremptionJours: 30, margeDefautPct: 20 });
    expect(toastr.success).toHaveBeenCalledWith('PARAMETRES.SEUILS.ENREGISTRES');
  });

  it('la case dit combien de produits seront touches, et envoie le choix', () => {
    const { c, el, fixture, pharma } = monter(TITULAIRE);
    fixture.detectChanges();
    expect(el.querySelector('[data-role="appliquer"]')).not.toBeNull();
    c.appliquer.set(true);
    c.enregistrer();
    expect(pharma.enregistrerSeuilsStock).toHaveBeenCalledWith({ seuilAlerteDefaut: 10, delaiPeremptionJours: 90, margeDefautPct: 20, appliquerAuxProduits: true });
    // Apres l'enregistrement, la case se decoche : on ne l'applique pas deux fois sans le vouloir.
    expect(c.appliquer()).toBe(false);
  });

  // 2026-12-26 : la marge par defaut appartient a l'officine, plus a la plateforme.
  it('la marge par defaut de l officine se lit et s enregistre', async () => {
    const { c, el, fixture, pharma } = monter(TITULAIRE);
    fixture.detectChanges();
    await fixture.whenStable();
    expect((el.querySelector('[data-role="marge"]') as HTMLInputElement).value).toBe('20');
    c.marge.set(30);
    c.enregistrer();
    expect(pharma.enregistrerSeuilsStock).toHaveBeenCalledWith({ seuilAlerteDefaut: 10, delaiPeremptionJours: 90, margeDefautPct: 30 });
    c.marge.set(250);
    expect(c.valide()).toBe(false);
    c.marge.set(1.5);
    expect(c.valide()).toBe(false);
  });

  it('des valeurs hors bornes ne partent pas', () => {
    const { c, pharma } = monter(TITULAIRE);
    c.delai.set(3);
    expect(c.valide()).toBe(false);
    c.enregistrer();
    c.delai.set(90);
    c.seuil.set(-2);
    c.enregistrer();
    expect(pharma.enregistrerSeuilsStock).not.toHaveBeenCalled();
  });

  it('un membre de l equipe lit les seuils sans pouvoir les changer', () => {
    const { el, fixture, c, pharma } = monter({ ...TITULAIRE, modifiable: false });
    fixture.detectChanges();
    expect(el.querySelector('[data-action="enregistrer-seuils"]')).toBeNull();
    expect(el.querySelector('[data-role="appliquer"]')).toBeNull();
    expect(el.querySelector('[data-role="lecture-seule"]')).not.toBeNull();
    expect((el.querySelector('[data-role="seuil"]') as HTMLInputElement).readOnly).toBe(true);
    c.enregistrer();
    expect(pharma.enregistrerSeuilsStock).not.toHaveBeenCalled();
  });
});
