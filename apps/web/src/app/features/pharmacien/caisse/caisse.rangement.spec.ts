// A la caisse, le vendeur voit ou prendre le produit, et s'il sort du
// refrigerateur (2026-11-23) : l'emplacement - ou a defaut le rayon - et la
// mention « au froid » suivent le produit dans la liste de choix. Le rayon se
// cherche aussi : taper « laits 1er » propose les laits de ce rayon.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';

import { CaisseComponent } from './caisse.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

function produit(id: string, libelle: string, rangement: Record<string, unknown>) {
  return {
    id: `s-${id}`, quantite: 6, seuilAlerte: 2, unite: 'boite', margeGnf: 0,
    medicament: { id, libelle, dci: null, nomCommercial: null, forme: null, dosage: null, categorie: 'MEDICAMENT', prixUnitaireGnf: 1000 },
    ...rangement,
  };
}

function monter() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PharmacienService,
        useValue: {
          getStocks: () => of({ success: true, data: [
            produit('ins', 'Insuline rapide', { rayon: null, emplacement: 'Réfrigérateur', conserverAuFroid: true }),
            produit('lait', 'Guigoz 1er âge', { rayon: { id: 'r1', nom: 'Laits 1er âge' }, emplacement: null, conserverAuFroid: false }),
            produit('para', 'Paracétamol 500 mg', { rayon: { id: 'r2', nom: 'Douleur et fièvre' }, emplacement: 'Tiroir 12', conserverAuFroid: false }),
            produit('zinc', 'Zinc 20 mg', {}),
          ] }),
          getVentes: () => of({ success: true, data: [] }),
          mouvementsCaisse: () => of({ success: true, data: [] }),
          getSessionCaisse: () => of({ success: true, data: null }),
        },
      },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(CaisseComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, i18n: TestBed.inject(I18nService) };
}

describe('caisse : ou prendre le produit', () => {
  it("l'emplacement d'abord, le rayon a defaut, et le froid", () => {
    const { c, i18n } = monter();
    const detail = (id: string) => c.optionsProduits().find((o) => o.valeur === id)!.detail!;
    const froid = i18n.t('PHARMACIEN.RANGEMENT.FROID_COURT');

    expect(detail('ins')).toContain('Réfrigérateur');
    expect(detail('ins')).toContain(froid);
    expect(detail('lait')).toContain('Laits 1er âge');
    expect(detail('para')).toContain('Tiroir 12');
    expect(detail('para')).not.toContain('Douleur et fièvre');
    expect(detail('para')).not.toContain(froid);
    // Rien de range : la quantite seule, sans separateur qui traine.
    expect(detail('zinc')).not.toMatch(/·\s*$/);
  });

  it('le rayon se cherche', () => {
    const { c } = monter();
    expect(c.optionsProduits().find((o) => o.valeur === 'lait')!.recherche).toContain('Laits 1er âge');
  });
});
