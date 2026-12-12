// Ce qui se prescrit, ou non, en consultation en ligne (lot T5), cote
// administration nationale.
//
// Ce que ce fichier tient :
//   - la page s'ouvre sur les produits refuses a distance (liste vide au depart) ;
//   - chaque geste exige un motif d'au moins 5 caracteres ;
//   - interdire, retirer, cocher et decocher appellent le bon service ;
//   - le bouton « decocher » n'apparait que sur un produit reglemente.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ProduitPrescriptionDistanceView } from '@baobaoheath/shared-types';

import { PrescriptionDistanceComponent } from './prescription-distance.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const produit = (o: Partial<ProduitPrescriptionDistanceView> = {}): ProduitPrescriptionDistanceView => ({
  id: 'med-1', libelle: 'Tramadol 50 mg', dci: 'Tramadol', forme: 'Gélule', dosage: '50 mg', numeroAmm: 'GN-1',
  estReglemente: false, interditADistance: null, ...o,
});

function monter(refuses: ProduitPrescriptionDistanceView[], resultats: ProduitPrescriptionDistanceView[] = []) {
  const service = {
    interditsADistance: vi.fn(() => of({ success: true, data: refuses })),
    rechercherProduitsDistance: vi.fn(() => of({ success: true, data: resultats })),
    interdireADistance: vi.fn(() => of({ success: true, data: produit() })),
    retirerInterditADistance: vi.fn(() => of({ success: true, data: produit() })),
    definirReglemente: vi.fn(() => of({ success: true, data: produit() })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PrescriptionDistanceComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(PrescriptionDistanceComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

describe('prescription à distance (administration nationale)', () => {
  it('s’ouvre sur une liste vide au départ', () => {
    const { el, service } = monter([]);
    expect(service.interditsADistance).toHaveBeenCalled();
    expect(el.querySelector('[data-role="vide"]')).not.toBeNull();
  });

  it('montre les produits refusés avec leur raison', () => {
    const { el } = monter([
      produit({ id: 'a', estReglemente: true }),
      produit({ id: 'b', interditADistance: { motif: 'Surveillance', ajouteLe: '2026-12-12T09:00:00Z', ajoutePar: { prenom: 'Mariama', nom: 'Bah' } } }),
    ]);
    const refuses = el.querySelector('[data-role="refuses"]')!;
    expect(refuses.querySelector('[data-produit="a"] [data-role="reglemente"]')).not.toBeNull();
    expect(refuses.querySelector('[data-produit="b"] [data-role="liste"]')).not.toBeNull();
    expect(refuses.querySelector('[data-produit="a"] [data-geste="DECOCHER"]')).not.toBeNull();
    expect(refuses.querySelector('[data-produit="b"] [data-geste="RETIRER"]')).not.toBeNull();
    expect(refuses.querySelector('[data-produit="b"] [data-geste="DECOCHER"]')).toBeNull();
  });

  it('ne cherche qu’à partir de 2 caractères', () => {
    const { c, service } = monter([], [produit()]);
    c.recherche = ' t ';
    c.chercher();
    expect(service.rechercherProduitsDistance).not.toHaveBeenCalled();
    c.recherche = 'tram';
    c.chercher();
    expect(service.rechercherProduitsDistance).toHaveBeenCalledWith('tram');
    expect(c.resultats()).toHaveLength(1);
  });

  it('interdire exige un vrai motif', () => {
    const { c, service } = monter([]);
    const p = produit();
    c.ouvrir(p, 'INTERDIRE');
    c.motif = 'non';
    c.confirmer(p);
    expect(service.interdireADistance).not.toHaveBeenCalled();
    c.motif = '  Risque de mésusage  ';
    c.confirmer(p);
    expect(service.interdireADistance).toHaveBeenCalledWith('med-1', 'Risque de mésusage');
    expect(c.geste()).toBeNull();
    expect(service.interditsADistance).toHaveBeenCalledTimes(2);
  });

  it('retirer, cocher et décocher appellent le bon service', () => {
    const { c, service } = monter([]);
    const p = produit();
    c.ouvrir(p, 'RETIRER'); c.motif = 'Plus de raison'; c.confirmer(p);
    expect(service.retirerInterditADistance).toHaveBeenCalledWith('med-1', 'Plus de raison');
    c.ouvrir(p, 'COCHER'); c.motif = 'Stupéfiant'; c.confirmer(p);
    expect(service.definirReglemente).toHaveBeenLastCalledWith('med-1', true, 'Stupéfiant');
    c.ouvrir(p, 'DECOCHER'); c.motif = 'Erreur d’import'; c.confirmer(p);
    expect(service.definirReglemente).toHaveBeenLastCalledWith('med-1', false, 'Erreur d’import');
  });

  it('un motif saisi pour un produit ne vaut pas pour un autre', () => {
    const { c, service } = monter([]);
    c.ouvrir(produit(), 'INTERDIRE');
    c.motif = 'Risque de mésusage';
    c.confirmer(produit({ id: 'autre' }));
    expect(service.interdireADistance).not.toHaveBeenCalled();
  });
});
