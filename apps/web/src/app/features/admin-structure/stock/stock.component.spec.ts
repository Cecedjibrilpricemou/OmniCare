// Le stock de la clinique (lot 9a, 2026-12-04) : receptions, seuil, prix de
// vente ; les alertes visibles.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ARegulariserView, StockCliniqueView } from '@baobaoheath/shared-types';

import { StockCliniqueComponent } from './stock.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const FICHE = (p: Partial<StockCliniqueView> = {}): StockCliniqueView => ({
  id: 'sk-1', idMedicament: 'm-1', libelle: 'Ceftriaxone', dosage: '1 g', forme: 'poudre', unite: 'ampoule', quantite: 0, seuilAlerte: 10,
  prixVenteGnf: null, prixReferenceGnf: 12000, alerte: 'RUPTURE', alertePeremption: null, lots: [], ...p,
});

function monter(fiches = [FICHE()], regul: ARegulariserView[] = []) {
  const api = {
    get: vi.fn((url: string) => of({ success: true, data: url.endsWith('/a-regulariser') ? regul : fiches })),
    post: vi.fn((url: string) => of({ success: true, data: url.includes('/a-regulariser/') ? [] : FICHE({ quantite: 20, alerte: null }) })),
    patch: vi.fn(() => of({ success: true, data: FICHE({ prixVenteGnf: 15000 }) })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [StockCliniqueComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(StockCliniqueComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('le stock de la clinique', () => {
  // Lot 9b : les prises donnees sans stock.
  it('a regulariser : sortir du stock quand il suffit', () => {
    const R = (p: Partial<ARegulariserView>): ARegulariserView => ({ id: 'cs-1', libelle: 'Ceftriaxone 1 g', quantite: 2, donneLe: '2026-12-06T08:00:00.000Z', hospitalisation: 'HO-7', enStock: 0, ...p });
    const { c, el, api } = monter([FICHE()], [R({}), R({ id: 'cs-2', enStock: 5 })]);
    expect(el.querySelector('[data-role="a-regulariser"]')).not.toBeNull();
    expect((el.querySelector('[data-regul="cs-1"] [data-action="regulariser"]') as HTMLButtonElement).disabled).toBe(true);
    c.regulariser(c.aRegulariser()[0]);
    expect(api.post).not.toHaveBeenCalled();
    c.regulariser(c.aRegulariser()[1]);
    expect(api.post).toHaveBeenCalledWith('/stock-clinique/a-regulariser/cs-2', {});
    expect(c.aRegulariser()).toEqual([]);
  });

  it('liste les fiches, l alerte visible', () => {
    const { el, api } = monter();
    expect(api.get).toHaveBeenCalledWith('/stock-clinique');
    expect(el.querySelector('[data-fiche="sk-1"] [data-alerte="RUPTURE"]')).not.toBeNull();
  });

  it('une reception demande un produit et une quantite', () => {
    const { c, api } = monter();
    expect(c.peutRecevoir()).toBe(false);
    c.choisir({ id: 'm-1', libelle: 'Ceftriaxone', dosage: '1 g', forme: 'poudre', prixReferenceGnf: 12000 });
    c.quantite.set(20);
    c.unite.set(' ampoule ');
    c.numeroLot.set('B7');
    c.peremption.set('2027-03-31');
    c.prixAchat.set(7500);
    c.recevoir();
    expect(api.post).toHaveBeenCalledWith('/stock-clinique/receptions', {
      idMedicament: 'm-1', quantite: 20, unite: 'ampoule', numeroLot: 'B7', datePeremption: '2027-03-31T00:00:00.000Z', prixAchatGnf: 7500,
    });
    expect(c.fiches()[0].quantite).toBe(20);
    expect(c.produit()).toBeNull();
  });

  it('le prix de vente : un nombre, ou vide pour le prix national', () => {
    const { c, api } = monter();
    const f = c.fiches()[0];
    c.ouvrirReglage(f);
    c.prixVente.set(15000);
    c.enregistrerReglage(f);
    expect(api.patch).toHaveBeenCalledWith('/stock-clinique/sk-1', { seuilAlerte: 10, prixVenteGnf: 15000 });
    c.ouvrirReglage(f);
    c.prixVente.set(null);
    c.enregistrerReglage(f);
    expect(api.patch).toHaveBeenLastCalledWith('/stock-clinique/sk-1', { seuilAlerte: 10, prixVenteGnf: null });
  });
});
