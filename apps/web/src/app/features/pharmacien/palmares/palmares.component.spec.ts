// Le palmares des ventes (2026-11-28).
//
// Ce que ce fichier tient :
//   - 30 jours par defaut ; la periode, la famille et le rayon repartent a
//     l'API ;
//   - un rayon d'une autre famille est oublie quand on change de famille ;
//   - les deux classements en quantite partagent la meme echelle ;
//   - les trois classements, ce qui dort et les tuiles s'affichent ;
//   - chaque texte existe en francais et en anglais.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import type { LignePalmaresView, PalmaresVentesView } from '@baobaoheath/shared-types';

import { PalmaresComponent } from './palmares.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';

function ligne(id: string, libelle: string, quantiteVendue: number, chiffreGnf: number, sur: Partial<LignePalmaresView> = {}): LignePalmaresView {
  return {
    idMedicament: id, libelle, categorie: 'MEDICAMENT', detail: null, rayon: null,
    quantiteVendue, chiffreGnf, quantiteEnStock: 10, unite: 'boite', valeurStockGnf: 0, ...sur,
  };
}

const DOLI = ligne('doli', 'Doliprane 500 mg', 50, 250000, { rayon: 'Douleur et fièvre' });
const AMOX = ligne('amox', 'Amoxicilline 500 mg', 20, 300000);
const ZINC = ligne('zinc', 'Zinc 20 mg', 2, 6000);
const LAIT = ligne('lait', 'Guigoz 1er âge', 0, 0, { quantiteEnStock: 6, valeurStockGnf: 540000 });

const PALMARES: PalmaresVentesView = {
  jours: 30,
  depuis: '2026-10-29T12:00:00.000Z',
  totaux: { chiffreGnf: 556000, quantiteVendue: 72, produitsVendus: 3, produitsSuivis: 4 },
  plusVendus: [DOLI, AMOX, ZINC],
  plusRentables: [AMOX, DOLI, ZINC],
  moinsVendus: [ZINC, AMOX, DOLI],
  dormants: [LAIT],
  nombreDormants: 1,
  valeurDormanteGnf: 540000,
};

const RAYONS = [
  { id: 'r-lait1', nom: 'Laits 1er âge', categorie: 'LAIT_INFANTILE', ordre: 0, produits: 1 },
  { id: 'r-douleur', nom: 'Douleur et fièvre', categorie: 'MEDICAMENT', ordre: 0, produits: 1 },
];

function monter(options: { erreur?: boolean; donnees?: PalmaresVentesView } = {}) {
  const appels: unknown[] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PalmaresComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PharmacienService,
        useValue: {
          getRayons: () => of({ success: true, data: RAYONS }),
          getPalmares: (filtre: unknown) => {
            appels.push(filtre);
            return options.erreur ? throwError(() => new Error('panne')) : of({ success: true, data: options.donnees ?? PALMARES });
          },
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(PalmaresComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { c: fixture.componentInstance, el, appels, rendre: () => { fixture.detectChanges(); return el; } };
}

describe('palmares : la demande', () => {
  it('30 jours par defaut, sans filtre', () => {
    const { appels } = monter();
    expect(appels).toEqual([{ jours: 30, categorie: undefined, idRayon: undefined }]);
  });

  it('la periode, la famille et le rayon repartent a l API', () => {
    const { c, appels } = monter();
    c.choisirPeriode(7);
    c.choisirFamille('MEDICAMENT');
    c.choisirRayon('r-douleur');
    expect(appels.at(-1)).toEqual({ jours: 7, categorie: 'MEDICAMENT', idRayon: 'r-douleur' });
  });

  it('changer de famille oublie un rayon d une autre famille, garde « sans rayon »', () => {
    const { c } = monter();
    c.choisirRayon('r-douleur');
    c.choisirFamille('LAIT_INFANTILE');
    expect(c.rayon()).toBe('');
    expect(c.rayonsProposes().map((r) => r.id)).toEqual(['r-lait1']);
    c.choisirRayon('SANS');
    c.choisirFamille('MEDICAMENT');
    expect(c.rayon()).toBe('SANS');
  });

  it('rechoisir la meme periode ne relance pas l appel', () => {
    const { c, appels } = monter();
    c.choisirPeriode(30);
    expect(appels).toHaveLength(1);
  });
});

describe('palmares : ce qui s affiche', () => {
  it('les trois classements, dans l ordre recu', () => {
    const { el } = monter();
    const noms = (cle: string) => [...el.querySelectorAll(`[data-classement="${cle}"] .bb-palm__ligne .bb-palm__nom`)]
      .map((n) => n.textContent!.trim());
    expect(noms('PLUS_VENDUS')).toEqual(['Doliprane 500 mg', 'Amoxicilline 500 mg', 'Zinc 20 mg']);
    expect(noms('PLUS_RENTABLES')[0]).toBe('Amoxicilline 500 mg');
    expect(noms('MOINS_VENDUS')[0]).toBe('Zinc 20 mg');
  });

  it('les classements en quantite partagent l echelle du plus vendu', () => {
    const { c } = monter();
    const [plus, argent, moins] = c.classements();
    expect(plus.max).toBe(50);
    expect(moins.max).toBe(50);
    expect(argent.max).toBe(300000);
    expect(c.largeur(DOLI, plus)).toBe(100);
    expect(c.largeur(ZINC, moins)).toBe(4);
  });

  it('ce qui dort, avec sa valeur, et les tuiles', () => {
    const { el } = monter();
    expect(el.querySelector('.bb-palm__table tbody')!.textContent).toContain('Guigoz 1er âge');
    const tuiles = [...el.querySelectorAll('.bb-palm__tuile-valeur')].map((t) => t.textContent!.replace(/\s+/g, ' ').trim());
    expect(tuiles[1]).toBe('72');
    expect(tuiles[2]).toBe('3 / 4');
  });

  it('aucune vente : un message, pas de classement vide', () => {
    const { el } = monter({
      donnees: { ...PALMARES, totaux: { ...PALMARES.totaux, produitsVendus: 0 }, plusVendus: [], plusRentables: [], moinsVendus: [] },
    });
    expect(el.querySelector('[data-classement]')).toBeNull();
    expect(el.querySelector('.bb-palm__message')).not.toBeNull();
  });

  it('une panne le dit, avec un bouton pour reessayer', () => {
    const { el, c } = monter({ erreur: true });
    expect(c.erreur()).toBe(true);
    expect(el.querySelector('.bb-palm__message--erreur button')).not.toBeNull();
  });
});

describe('palmares : les textes', () => {
  it('chaque cle existe en francais et en anglais, et le menu y mene', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    expect(Object.keys(en.PHARMACIEN.PALMARES).sort()).toEqual(Object.keys(fr.PHARMACIEN.PALMARES).sort());
    expect(typeof en.PHARMACIEN.NAV_PALMARES).toBe('string');
    const source = ['palmares.component.html', 'palmares.component.ts']
      .map((f) => readFileSync(join(process.cwd(), 'src', 'app', 'features', 'pharmacien', 'palmares', f), 'utf8')).join(' ');
    // Une cle qui finit par « _ » est le debut d'une cle composee (PERIODE_ + 30) :
    // ses valeurs sont verifiees juste en dessous.
    for (const cle of new Set(source.match(/PHARMACIEN\.PALMARES\.[A-Z_0-9]*[A-Z0-9]\b/g))) {
      expect(typeof fr.PHARMACIEN.PALMARES[cle.split('.')[2]], cle).toBe('string');
    }
    for (const p of [7, 30, 90]) expect(typeof fr.PHARMACIEN.PALMARES[`PERIODE_${p}`]).toBe('string');
    const menu = readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'components', 'pharmacien-layout', 'pharmacien-layout.component.ts'), 'utf8');
    expect(menu).toMatch(/NAV_PALMARES.*'\/pharmacien\/palmares'.*\['TITULAIRE', 'ADJOINT'\]/);
  });
});
