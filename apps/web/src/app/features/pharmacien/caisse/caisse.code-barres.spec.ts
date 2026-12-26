// A la caisse, la douchette (2026-11-28) : le vendeur scanne la boite, le
// produit entre au panier. Scanner deux fois la meme boite en vend deux ; un
// code inconnu le dit, et n'ajoute rien.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';

import { CaisseComponent } from './caisse.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';

function produit(id: string, libelle: string, codeBarres: string | null) {
  return {
    id: `s-${id}`, quantite: 6, seuilAlerte: 2, unite: 'boite', margeGnf: 0, codeBarres,
    medicament: { id, libelle, dci: null, nomCommercial: null, forme: null, dosage: null, categorie: 'MEDICAMENT', prixUnitaireGnf: 1000 },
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
            produit('doli', 'Doliprane 500 mg', '3400930000017'),
            produit('zinc', 'Zinc 20 mg', '6111000000001'),
            produit('amox', 'Amoxicilline 500 mg', null),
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
  return fixture.componentInstance;
}

const panier = (c: CaisseComponent) => c.lignes().map((l) => [l.idMedicament(), l.quantite()]);

const scanner = (c: CaisseComponent, code: string) => {
  c.codeScan.set(code);
  c.scannerProduit();
};

describe('caisse : le scan a la douchette', () => {
  it('le premier scan remplit la ligne vide', () => {
    const c = monter();
    scanner(c, '3400930000017');
    expect(panier(c)).toEqual([['doli', 1]]);
    // Le champ se vide, pret pour la boite suivante.
    expect(c.codeScan()).toBe('');
    expect(c.scanMessage()?.erreur).toBe(false);
  });

  it('la meme boite scannee deux fois en vend deux ; une autre boite ouvre une ligne', () => {
    const c = monter();
    scanner(c, '3400930000017');
    scanner(c, '3400930000017');
    scanner(c, ' 6111000000001 ');
    expect(panier(c)).toEqual([['doli', 2], ['zinc', 1]]);
  });

  it('une douchette sur un clavier francais (« &é"\'( ») est comprise', () => {
    const c = monter();
    scanner(c, '"\'ààç"ààààà&è');
    expect(panier(c)).toEqual([['doli', 1]]);
  });

  it('un code inconnu le dit, et n ajoute rien', () => {
    const c = monter();
    scanner(c, '9999999999999');
    expect(panier(c)).toEqual([['', 1]]);
    expect(c.scanMessage()?.erreur).toBe(true);
    expect(c.scanMessage()?.texte).toContain('9999999999999');
  });

  it('la camera suit le meme chemin que la douchette, et se ferme', () => {
    const c = monter();
    c.cameraProduit.set(true);
    c.onProduitScanne('3400930000017');
    expect(c.cameraProduit()).toBe(false);
    expect(panier(c)).toEqual([['doli', 1]]);
  });

  it('un scan vide ne fait rien', () => {
    const c = monter();
    scanner(c, '   ');
    expect(panier(c)).toEqual([['', 1]]);
    expect(c.scanMessage()).toBeNull();
  });
});
