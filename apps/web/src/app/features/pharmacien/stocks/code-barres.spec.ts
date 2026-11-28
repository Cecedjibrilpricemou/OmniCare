// Le code-barres des boites, lu a la douchette (2026-11-28).
//
// Une douchette tape le code comme un clavier, puis Entree. Ce fichier tient :
//   - le code scanne dans la recherche isole sa ligne, et elle seule ;
//   - un code inconnu propose de l'attacher a un produit sans code, ou de
//     creer le produit avec (le titulaire seul) ;
//   - un nom de produit tape dans la recherche n'est jamais pris pour un code ;
//   - chaque texte existe en francais et en anglais.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';

import { PharmacienStocksComponent, codeBarresDe } from './stocks.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { AuthService } from '../../../core/services/auth.service';

function stock(id: string, libelle: string, codeBarres: string | null) {
  return {
    id, quantite: 10, seuilAlerte: 2, unite: 'boite', margeGnf: 0, peremptionLaPlusProche: null, codeBarres,
    medicament: {
      id: `m-${id}`, libelle, dci: null, nomCommercial: null, classeTherapeutique: null,
      forme: null, dosage: null, categorie: 'MEDICAMENT', prixUnitaireGnf: 1000,
    },
  };
}

const DONNEES = [
  stock('d', 'Doliprane 500 mg', '3400930000017'),
  stock('a', 'Amoxicilline 500 mg', null),
  stock('z', 'Zinc 20 mg', null),
];

function monter(roleOfficine = 'TITULAIRE') {
  const ouvertures: unknown[] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PharmacienStocksComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PharmacienService,
        useValue: {
          getStocks: () => of({ success: true, data: DONNEES }),
          getRayons: () => of({ success: true, data: [] }),
          getMedicaments: () => of({ success: true, data: [] }),
          getMouvementsStock: () => of({ success: true, data: [] }),
        },
      },
      { provide: AuthService, useValue: { currentUser: signal({ roleOfficine }) } },
      {
        provide: MatDialog,
        useValue: { open: (_c: unknown, config: { data: unknown }) => { ouvertures.push(config.data); return { afterClosed: () => of(false) }; } },
      },
    ],
  });
  const fixture = TestBed.createComponent(PharmacienStocksComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = () => { fixture.detectChanges(); return el; };
  return { c: fixture.componentInstance, rendre, ouvertures };
}

const produits = (el: HTMLElement) =>
  [...el.querySelectorAll('table.bb-ph-stocks__table tbody tr')].map(
    (tr) => tr.querySelector('.bb-ph-stocks__produit-nom')?.textContent?.trim(),
  );

describe('codeBarresDe : ce qui est un code-barres', () => {
  it('reconnait les EAN-8, EAN-13 et GTIN-14, espaces de la douchette retires', () => {
    expect(codeBarresDe('3400930000017')).toBe('3400930000017');
    expect(codeBarresDe(' 3400930000017 ')).toBe('3400930000017');
    expect(codeBarresDe('96385074')).toBe('96385074');
    expect(codeBarresDe('10012345678902')).toBe('10012345678902');
  });

  it('reconnait un code tape par une douchette sur un clavier francais', () => {
    expect(codeBarresDe('"\'ààç"ààààà&è')).toBe('3400930000017');
  });

  it('un nom ou un nombre trop court reste une recherche ordinaire', () => {
    expect(codeBarresDe('doliprane')).toBeNull();
    expect(codeBarresDe('500')).toBeNull();
    expect(codeBarresDe('')).toBeNull();
  });
});

describe('stocks : le scan dans la recherche', () => {
  it('un code connu isole sa ligne, et elle seule', () => {
    const { c, rendre } = monter();
    c.searchQuery.set('3400930000017');
    expect(produits(rendre())).toEqual(['Doliprane 500 mg']);
    expect(c.codeInconnu()).toBeNull();
  });

  it('affiche le code sous le nom du produit', () => {
    const { rendre } = monter();
    const codes = [...rendre().querySelectorAll('table.bb-ph-stocks__table .bb-ph-stocks__code')];
    expect(codes.map((e) => e.textContent!.trim())).toEqual(['3400930000017']);
  });

  it('un code inconnu propose les produits sans code, et ouvre « Ranger » avec le code', () => {
    const { c, rendre, ouvertures } = monter();
    c.searchQuery.set('6111000000001');
    const el = rendre();
    expect(c.codeInconnu()).toBe('6111000000001');
    expect(el.querySelector('.bb-ph-stocks__code-inconnu')).not.toBeNull();
    // Le Doliprane a deja son code : on ne le propose pas.
    expect(c.optionsAssociation().map((o) => o.valeur)).toEqual(['a', 'z']);

    c.stockAAssocier.set('a');
    c.associerCode('6111000000001');
    expect(ouvertures).toHaveLength(1);
    expect(ouvertures[0]).toEqual(expect.objectContaining({ idStock: 'a', codeBarres: '6111000000001' }));
  });

  it('creer un produit avec le code : le titulaire seul, formulaire pre-rempli', () => {
    const { c, rendre } = monter('TITULAIRE');
    c.searchQuery.set('6111000000001');
    rendre();
    c.creerAvecCode('6111000000001');
    expect(c.showProduitForm()).toBe(true);
    expect(c.formProduit.codeBarres).toBe('6111000000001');

    const preparateur = monter('PREPARATEUR');
    preparateur.c.searchQuery.set('6111000000001');
    const el = preparateur.rendre();
    // Il peut attacher le code, pas creer de produit.
    expect(el.querySelector('.bb-ph-stocks__code-inconnu .pi-link')).not.toBeNull();
    expect(el.querySelector('.bb-ph-stocks__code-inconnu .pi-plus')).toBeNull();
  });

  it('le code lu par la camera va dans la recherche, et la camera se ferme', () => {
    const { c, rendre } = monter();
    c.cameraOuverte.set(true);
    c.onCodeCamera('3400930000017');
    expect(c.cameraOuverte()).toBe(false);
    expect(produits(rendre())).toEqual(['Doliprane 500 mg']);
  });

  it('un nom de produit ne declenche jamais la proposition', () => {
    const { c } = monter();
    c.searchQuery.set('zinc');
    expect(c.codeInconnu()).toBeNull();
  });
});

describe('le code-barres : les textes', () => {
  it('chaque cle existe en francais et en anglais', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    expect(Object.keys(en.PHARMACIEN.CODE_BARRES).sort()).toEqual(Object.keys(fr.PHARMACIEN.CODE_BARRES).sort());
    for (const k of ['SCAN', 'SCAN_AIDE', 'SCAN_INCONNU', 'SCAN_AJOUTE']) {
      expect(typeof fr.PHARMACIEN.CAISSE[k], k).toBe('string');
      expect(typeof en.PHARMACIEN.CAISSE[k], k).toBe('string');
    }
  });
});
