// 2026-12-26 : la couverture produit par produit, espace assureur.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ProduitCatalogueAssureurView, ProduitCouvertureView } from '@baobaoheath/shared-types';

import { ProduitsCouvertsComponent, tauxSaisi } from './produits-couverts.component';
import { AssureurService } from '../../../core/services/assureur.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const BROSSE: ProduitCatalogueAssureurView = { idMedicament: 'm-1', libelle: 'Brosse a dents', dci: null, forme: null, dosage: null, categorie: 'HYGIENE', regle: null };
const REGLE: ProduitCouvertureView = { idMedicament: 'm-1', libelle: 'Brosse a dents', dci: null, categorie: 'HYGIENE', exclu: true, tauxPourcent: null, motif: null, modifieLe: '2026-12-26T10:00:00.000Z' };

function monter() {
  const service = {
    mesProduitsCouverture: vi.fn(() => of({ success: true, data: [] as ProduitCouvertureView[] })),
    rechercherProduits: vi.fn(() => of({ success: true, data: [BROSSE] })),
    fixerProduitCouverture: vi.fn(() => of({ success: true, data: [REGLE] })),
    retirerProduitCouverture: vi.fn(() => of({ success: true, data: [] as ProduitCouvertureView[] })),
  };
  const toastr = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    imports: [ProduitsCouvertsComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AssureurService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ProduitsCouvertsComponent);
  fixture.detectChanges();
  return { fixture, comp: fixture.componentInstance, service, toastr, el: fixture.nativeElement as HTMLElement };
}

describe('ProduitsCouvertsComponent', () => {
  it('tauxSaisi : vide = taux de la categorie, sinon 1 a 100', () => {
    expect(tauxSaisi('')).toBeNull();
    expect(tauxSaisi('50')).toBe(50);
    expect(tauxSaisi('0')).toBeUndefined();
    expect(tauxSaisi('120')).toBeUndefined();
  });

  it('cherche un produit et l exclut', () => {
    const { comp, service, toastr, fixture, el } = monter();
    comp.recherche.set('brosse');
    comp.chercher();
    fixture.detectChanges();
    expect(el.textContent).toContain('Brosse a dents');
    comp.fixer('m-1', true);
    expect(service.fixerProduitCouverture).toHaveBeenCalledWith('m-1', { exclu: true, tauxPourcent: null });
    expect(comp.regles()).toEqual([REGLE]);
    expect(comp.resultats()![0]!.regle).toEqual({ exclu: true, tauxPourcent: null });
    expect(toastr.success).toHaveBeenCalledWith('ASSUREUR.PRODUITS_COUVERTS.ENREGISTRE');
  });

  it('prendre en charge avec un taux invalide est refuse', () => {
    const { comp, service, toastr } = monter();
    comp.saisirTaux('m-1', '150');
    comp.fixer('m-1', false);
    expect(service.fixerProduitCouverture).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalledWith('ASSUREUR.PRODUITS_COUVERTS.TAUX_INVALIDE');
  });

  it('prendre en charge a 50 % avec un motif', () => {
    const { comp, service } = monter();
    comp.saisirTaux('m-1', '50');
    comp.saisirMotif('m-1', ' brosse post-operatoire ');
    comp.fixer('m-1', false);
    expect(service.fixerProduitCouverture).toHaveBeenCalledWith('m-1', { exclu: false, tauxPourcent: 50, motif: 'brosse post-operatoire' });
  });
});
