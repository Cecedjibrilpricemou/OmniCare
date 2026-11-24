// Le stock d'une officine compte des centaines de produits. Affiche en
// cartes, il fallait faire defiler des ecrans entiers pour trouver ce qu'il
// faut commander, et les noms longs etaient coupes.
//
// L'ecran est un tableau : une ligne par produit, nom complet, colonnes
// triables, filtre par etat. Les produits a commander viennent en premier.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';

import { PharmacienStocksComponent } from './stocks.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { AuthService } from '../../../core/services/auth.service';

const DANS_10_JOURS = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString();
const DANS_1_AN = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString();

function stock(id: string, libelle: string, quantite: number, seuilAlerte: number, prix: number, peremption: string | null) {
  return {
    id, quantite, seuilAlerte, unite: 'boite', margeGnf: 0, peremptionLaPlusProche: peremption,
    medicament: {
      id: `m-${id}`, libelle, dci: null, nomCommercial: null, classeTherapeutique: null,
      forme: null, dosage: null, categorie: 'MEDICAMENT', prixUnitaireGnf: prix,
    },
  };
}

const STOCKS = [
  stock('a', 'Amoxicilline 500 mg gélules boîte de 16 — laboratoire de référence', 120, 10, 15000, DANS_1_AN), // normal
  stock('b', 'Paracétamol 500 mg', 3, 10, 5000, DANS_1_AN),                                                        // critique
  stock('c', 'Ibuprofène 400 mg', 15, 10, 8000, DANS_10_JOURS),                                                    // faible, perime bientot
  stock('d', 'Zinc 20 mg', 0, 5, 3000, null),                                                                     // rupture = critique
];

function monter(roleOfficine: string = 'TITULAIRE', donnees: unknown[] = STOCKS, rayons: unknown[] = []) {
  const pharma = {
    getStocks: () => of({ success: true, data: donnees }),
    getRayons: () => of({ success: true, data: rayons }),
    getMedicaments: () => of({ success: true, data: [] }),
    getMouvementsStock: () => of({ success: true, data: [] }),
  };
  TestBed.configureTestingModule({
    imports: [PharmacienStocksComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: pharma },
      { provide: AuthService, useValue: { currentUser: signal({ roleOfficine }) } },
    ],
  });
  const fixture = TestBed.createComponent(PharmacienStocksComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = () => { fixture.detectChanges(); return el; };
  return { c: fixture.componentInstance, el, rendre };
}

const produits = (el: HTMLElement) =>
  [...el.querySelectorAll('table.bb-ph-stocks__table tbody tr')].map(
    (tr) => tr.querySelector('.bb-ph-stocks__produit-nom')?.textContent?.trim(),
  );

describe('stocks pharmacien : tableau', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('affiche un tableau, une ligne par produit, sans cartes', () => {
    const { el } = monter();
    expect(el.querySelector('table.bb-ph-stocks__table')).not.toBeNull();
    expect(el.querySelectorAll('table.bb-ph-stocks__table tbody tr').length).toBe(4);
    expect(el.querySelector('.bb-ph-stocks__card')).toBeNull();
  });

  it('montre le nom complet, sans le couper', () => {
    const { el } = monter();
    const nom = [...el.querySelectorAll('.bb-ph-stocks__produit-nom')]
      .find((n) => n.textContent?.includes('Amoxicilline'))!;
    expect(nom.textContent).toContain('laboratoire de référence');
  });

  it('met d’abord ce qu’il faut commander : critique, puis faible, puis normal', () => {
    const { el } = monter();
    expect(produits(el)).toEqual(['Zinc 20 mg', 'Paracétamol 500 mg', 'Ibuprofène 400 mg',
      'Amoxicilline 500 mg gélules boîte de 16 — laboratoire de référence']);
  });

  it('trie par colonne, et inverse au second clic', () => {
    const { el, rendre } = monter();
    const entete = () => el.querySelector<HTMLButtonElement>('th[data-colonne="quantite"] button')!;
    entete().click();
    expect(produits(rendre())[0]).toBe('Zinc 20 mg');
    expect(el.querySelector('th[data-colonne="quantite"]')!.getAttribute('aria-sort')).toBe('ascending');
    entete().click();
    expect(produits(rendre())[0]).toContain('Amoxicilline');
    expect(el.querySelector('th[data-colonne="quantite"]')!.getAttribute('aria-sort')).toBe('descending');
  });

  it('filtre par état', () => {
    const { el, rendre } = monter();
    el.querySelector<HTMLButtonElement>('[data-filtre="CRITIQUE"]')!.click();
    expect(produits(rendre())).toEqual(['Zinc 20 mg', 'Paracétamol 500 mg']);
    el.querySelector<HTMLButtonElement>('[data-filtre="PEREMPTION"]')!.click();
    expect(produits(rendre())).toEqual(['Ibuprofène 400 mg']);
    el.querySelector<HTMLButtonElement>('[data-filtre="TOUS"]')!.click();
    expect(produits(rendre()).length).toBe(4);
  });

  it('indique le nombre de produits de chaque filtre', () => {
    const { el } = monter();
    const texte = (f: string) => el.querySelector(`[data-filtre="${f}"]`)!.textContent!;
    expect(texte('CRITIQUE')).toContain('2');
    expect(texte('FAIBLE')).toContain('1');
    expect(texte('NORMAL')).toContain('1');
    expect(texte('PEREMPTION')).toContain('1');
  });

  it('exporte ce que le tableau affiche, dans le même ordre', () => {
    const { c, el, rendre } = monter();
    el.querySelector<HTMLButtonElement>('[data-filtre="CRITIQUE"]')!.click();
    rendre();
    expect(c.stocksFiltres().map((s) => s.id)).toEqual(['d', 'b']);
  });

  it('réserve l’inventaire au titulaire', () => {
    expect(monter('TITULAIRE').el.querySelectorAll('tbody .bb-ph-stocks__inventaire-btn').length).toBe(4);
    TestBed.resetTestingModule();
    expect(monter('CAISSIER').el.querySelectorAll('tbody .bb-ph-stocks__inventaire-btn').length).toBe(0);
  });
});

// Le 2026-11-22 : retrouver un produit par son type ou sa forme, sans les
// accents ; voir ce qui se vend, ce qui va manquer, et ce qui dort.
describe('stocks pharmacien : types de produits et rythme des ventes', () => {
  beforeEach(() => TestBed.resetTestingModule());

  /** vendus30j / vendus90j : ce qui est sorti du rayon. */
  function article(id: string, libelle: string, quantite: number, vendus30j: number, vendus90j: number, categorie = 'MEDICAMENT', forme: string | null = null) {
    const s = stock(id, libelle, quantite, 5, 1000, null);
    return { ...s, vendus30j, vendus90j, medicament: { ...s.medicament, categorie, forme } };
  }
  const RAYON = [
    article('p', 'Paracétamol 500 mg', 20, 60, 150, 'MEDICAMENT', 'Comprimé'),   // 2/jour : 10 jours de stock
    article('a', 'Amoxicilline 250 mg', 100, 30, 90, 'MEDICAMENT', 'comprime'),  // 1/jour : 100 jours
    article('s', 'Sirop toux', 12, 0, 0, 'MEDICAMENT', 'Sirop'),                 // dort
    article('h', 'Savon doux', 40, 90, 200, 'HYGIENE'),                          // 3/jour : 13 jours
    article('r', 'Crème solaire', 0, 0, 0, 'COSMETIQUE'),                         // vide, rien a dire
  ];

  it('la recherche ignore les accents et la casse : « paracetamol » trouve « Paracétamol »', () => {
    const { c, el, rendre } = monter('TITULAIRE', RAYON);
    c.searchQuery.set('PARACETAMOL');
    expect(produits(rendre())).toEqual(['Paracétamol 500 mg']);
    c.searchQuery.set('creme');
    expect(produits(rendre())).toEqual(['Crème solaire']);
  });

  it('filtre par type de produit, et par forme malgre accents et casse', () => {
    const { c, el, rendre } = monter('TITULAIRE', RAYON);
    expect(c.categoriesPresentes()).toEqual(['MEDICAMENT', 'COSMETIQUE', 'HYGIENE']);
    c.categorieFiltre.set('HYGIENE');
    expect(produits(rendre())).toEqual(['Savon doux']);
    c.categorieFiltre.set('');
    // « Comprimé » et « comprime » sont la meme forme : un seul choix.
    expect(c.formesPresentes()).toEqual(['Comprimé', 'Sirop']);
    c.formeFiltre.set('Comprimé');
    expect(produits(rendre()).sort()).toEqual(['Amoxicilline 250 mg', 'Paracétamol 500 mg']);
  });

  it('« Les plus vendus » range par ventes des 30 derniers jours, les plus fortes d abord', () => {
    const { el, rendre } = monter('TITULAIRE', RAYON);
    el.querySelector<HTMLButtonElement>('.bb-ph-stocks__plus-vendus')!.click();
    expect(produits(rendre()).slice(0, 3)).toEqual(['Savon doux', 'Paracétamol 500 mg', 'Amoxicilline 250 mg']);
  });

  it('« À commander » : ce qui se vend et tiendra moins de 15 jours a ce rythme', () => {
    const { el, rendre } = monter('TITULAIRE', RAYON);
    el.querySelector<HTMLButtonElement>('[data-filtre="A_COMMANDER"]')!.click();
    expect(produits(rendre()).sort()).toEqual(['Paracétamol 500 mg', 'Savon doux']);
    expect(el.querySelector('.bb-ph-stocks__aide-filtre')).not.toBeNull();
  });

  it('« Sans vente » : en rayon et pas sorti depuis 90 jours ; un rayon vide n est pas concerne', () => {
    const { el, rendre } = monter('TITULAIRE', RAYON);
    el.querySelector<HTMLButtonElement>('[data-filtre="SANS_VENTE"]')!.click();
    expect(produits(rendre())).toEqual(['Sirop toux']);
  });

  it('montre les ventes et les jours de stock qui restent', () => {
    const { c, el } = monter('TITULAIRE', RAYON);
    expect(c.couverture(RAYON[0] as never)).toBe(10);
    expect(c.couverture(RAYON[2] as never)).toBeNull();
    const ligne = [...el.querySelectorAll('table.bb-ph-stocks__table tbody tr')].find((tr) => tr.textContent!.includes('Paracétamol'))!;
    expect(ligne.querySelector('.bb-ph-stocks__ventes')!.textContent).toMatch(/60/);
    expect(ligne.querySelector('.bb-ph-stocks__couverture--courte')).not.toBeNull();
  });
});

// Le 2026-11-23 : ranger comme dans une vraie officine - le rayon, l'endroit
// exact, le froid ; le retrouver par son rayon ou son emplacement.
describe('stocks pharmacien : rayons et rangement', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const RAYONS = [
    { id: 'r-lait1', nom: 'Laits 1er âge', categorie: 'LAIT_INFANTILE', ordre: 0, produits: 1 },
    { id: 'r-douleur', nom: 'Douleur et fièvre', categorie: 'MEDICAMENT', ordre: 0, produits: 1 },
  ];
  const lait = {
    ...stock('l', 'Guigoz 1er âge 800 g', 6, 2, 90000, null),
    rayon: { id: 'r-lait1', nom: 'Laits 1er âge' }, emplacement: 'Rayon 3, étagère B', conserverAuFroid: false,
  };
  lait.medicament.categorie = 'LAIT_INFANTILE';
  const insuline = { ...stock('i', 'Insuline rapide', 4, 2, 120000, null), rayon: null, emplacement: 'Réfrigérateur', conserverAuFroid: true };
  const doliprane = { ...stock('p', 'Paracétamol 500 mg', 40, 10, 5000, null), rayon: { id: 'r-douleur', nom: 'Douleur et fièvre' } };
  const DONNEES = [lait, insuline, doliprane];

  it('montre ou trouver le produit, et le froid', () => {
    const { el } = monter('TITULAIRE', DONNEES, RAYONS);
    const rangements = [...el.querySelectorAll('table.bb-ph-stocks__table .bb-ph-stocks__rangement')];
    expect(rangements.map((r) => r.textContent!.replace(/\s+/g, ' ').trim())).toContain('Laits 1er âge · Rayon 3, étagère B');
    // Le froid : un badge, sur l'insuline seulement.
    expect(el.querySelectorAll('table.bb-ph-stocks__table .bb-ph-stocks__rangement .bb-badge')).toHaveLength(1);
  });

  it('filtre par rayon, et par « sans rayon »', () => {
    const { c, el, rendre } = monter('TITULAIRE', DONNEES, RAYONS);
    c.rayonFiltre.set('r-lait1');
    expect(produits(rendre())).toEqual(['Guigoz 1er âge 800 g']);
    c.rayonFiltre.set('SANS');
    expect(produits(rendre())).toEqual(['Insuline rapide']);
    void el;
  });

  it('le filtre ne propose que les rayons de la famille choisie', () => {
    const { c } = monter('TITULAIRE', DONNEES, RAYONS);
    expect(c.rayonsDuFiltre().map((r) => r.id)).toEqual(['r-lait1', 'r-douleur']);
    c.categorieFiltre.set('LAIT_INFANTILE');
    expect(c.rayonsDuFiltre().map((r) => r.id)).toEqual(['r-lait1']);
  });

  it('la recherche trouve par rayon et par emplacement, sans accents', () => {
    const { c, rendre } = monter('TITULAIRE', DONNEES, RAYONS);
    c.searchQuery.set('refrigerateur');
    expect(produits(rendre())).toEqual(['Insuline rapide']);
    c.searchQuery.set('laits 1er age');
    expect(produits(rendre())).toEqual(['Guigoz 1er âge 800 g']);
  });

  it('ranger : titulaire, adjoint, preparateur ; organiser les rayons : le titulaire seul', () => {
    for (const role of ['TITULAIRE', 'ADJOINT', 'PREPARATEUR']) {
      TestBed.resetTestingModule();
      const { el } = monter(role, DONNEES, RAYONS);
      expect(el.querySelectorAll('tbody .bb-ph-stocks__ranger-btn').length).toBe(3);
      expect(el.querySelector('.bb-page-head__actions .pi-th-large') !== null).toBe(role === 'TITULAIRE');
    }
    TestBed.resetTestingModule();
    expect(monter('CAISSIER', DONNEES, RAYONS).el.querySelectorAll('tbody .bb-ph-stocks__ranger-btn').length).toBe(0);
  });

  it('chaque cle des rayons et du rangement existe en francais et en anglais', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    for (const bloc of ['RAYONS', 'RANGEMENT']) {
      expect(Object.keys(en.PHARMACIEN[bloc]).sort()).toEqual(Object.keys(fr.PHARMACIEN[bloc]).sort());
    }
    const sources = ['stocks.component.html', 'stocks.component.ts', 'rangement-dialog.component.ts', 'rayons-dialog.component.ts']
      .map((f) => readFileSync(join(process.cwd(), 'src', 'app', 'features', 'pharmacien', 'stocks', f), 'utf8')).join(' ');
    for (const cle of new Set(sources.match(/PHARMACIEN\.(RAYONS|RANGEMENT)\.[A-Z_]+/g))) {
      const [, bloc, k] = cle.split('.');
      expect(typeof fr.PHARMACIEN[bloc][k], cle).toBe('string');
    }
  });
});
