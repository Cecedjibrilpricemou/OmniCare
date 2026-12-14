// Les graphiques des tableaux de bord (2026-12-14).
//
// Ce que ce fichier tient :
//   - les graduations rondes de l'axe, les nombres abreges, les parts, les
//     evolutions ;
//   - les colonnes : une legende des deux series, l'empilement (seule la
//     serie du haut a les coins arrondis), l'infobulle au clavier, le tableau
//     sans les lignes vides ;
//   - la barre en parts : la part ecrite quand elle tient, l'infobulle au
//     clavier, le tableau ;
//   - les barres et la pyramide : la valeur au bout, le tableau ; le detail
//     d'une barre en colonne du tableau ;
//   - la carte de chaleur : cinq marches, la case vide a part, les heures
//     vides des bords retirees, le nombre sous la souris, le tableau ;
//   - rien a montrer : un message, pas un graphique vide ;
//   - chaque cle existe en francais et en anglais.
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { LOCALE_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { I18nService } from '../../services/i18n.service';
import { BlocGraphiqueComponent } from './bloc-graphique.component';
import { GraphiqueColonnesComponent, type PointColonnes } from './graphique-colonnes.component';
import { GraphiquePartsComponent, type PartGraphique } from './graphique-parts.component';
import { GraphiqueBarresComponent, type LigneBarres } from './graphique-barres.component';
import { GraphiquePyramideComponent, type LignePyramide } from './graphique-pyramide.component';
import { GraphiqueChaleurComponent } from './graphique-chaleur.component';
import { evolution, graduations, nombreAxe, part, pasEtiquettes } from './graphiques.util';

registerLocaleData(localeFr);

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function configurer(): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: LOCALE_ID, useValue: 'fr' },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
}

describe('les calculs', () => {
  it('des graduations rondes, qui couvrent le maximum', () => {
    expect(graduations(0)).toEqual([0]);
    expect(graduations(3)).toEqual([0, 1, 2, 3]);
    expect(graduations(31)).toEqual([0, 10, 20, 30, 40]);
    expect(graduations(7)).toEqual([0, 2, 4, 6, 8]);
    expect(graduations(900_000)).toEqual([0, 500_000, 1_000_000]);
  });

  it('des nombres entiers sous 10 000, abreges au-dela', () => {
    expect(nombreAxe(2000, 4000, 'fr')).toBe('2 000');
    expect(nombreAxe(500_000, 1_000_000, 'fr')).toBe('500 k');
    expect(nombreAxe(1_000_000, 1_000_000, 'en')).toBe('1M');
  });

  it('les parts, les evolutions, les etiquettes de l axe', () => {
    expect(part(1, 3)).toBe(33);
    expect(part(1, 0)).toBe(0);
    expect(evolution(150, 100)).toBe(50);
    expect(evolution(50, 100)).toBe(-50);
    expect(evolution(5, 0)).toBeNull();
    expect([6, 24, 31].map(pasEtiquettes)).toEqual([1, 3, 5]);
  });
});

@Component({
  standalone: true,
  imports: [BlocGraphiqueComponent, GraphiqueColonnesComponent],
  template: `
<app-bloc-graphique #b titre="Les visites">
  <app-graphique-colonnes titre="Les visites" [series]="series" [points]="points()" [enTableau]="b.enTableau()" />
</app-bloc-graphique>`,
})
class HoteColonnes {
  readonly series = [{ libelle: 'Deja venus' }, { libelle: 'Premieres' }];
  readonly points = signal<PointColonnes[]>([
    { etiquette: '1', detail: 'lundi 1', valeurs: [2, 1] },
    { etiquette: '2', detail: 'mardi 2', valeurs: [0, 0] },
    { etiquette: '3', detail: 'mercredi 3', valeurs: [3, 0] },
  ]);
}

describe('les colonnes', () => {
  beforeEach(configurer);

  function monter() {
    const fixture = TestBed.createComponent(HoteColonnes);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('une legende pour deux series ; seule la serie du haut a les coins arrondis', () => {
    const { el } = monter();
    expect(el.querySelectorAll('[data-role="legende"] li')).toHaveLength(2);
    const colonnes = el.querySelectorAll('.bb-graph__colonne');
    expect(colonnes).toHaveLength(3);
    // Le premier jour : deux segments, le haut est la 2e serie.
    const segments = colonnes[0]!.querySelectorAll('.bb-graph__segment');
    expect(segments).toHaveLength(2);
    expect(segments[1]!.classList).toContain('bb-graph__s1');
    expect(segments[1]!.classList).toContain('bb-graph__segment--haut');
    expect(segments[0]!.classList).not.toContain('bb-graph__segment--haut');
    // Un jour a zero ne dessine rien.
    expect(colonnes[1]!.querySelectorAll('.bb-graph__segment')).toHaveLength(0);
    // Le troisieme jour : une seule serie, qui est donc le haut.
    expect(colonnes[2]!.querySelector('.bb-graph__segment')!.classList).toContain('bb-graph__segment--haut');
  });

  it('les fleches du clavier montrent chaque serie et le total', async () => {
    const { fixture, el } = monter();
    const zone = el.querySelector<HTMLElement>('.bb-graph__zone')!;
    zone.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    fixture.detectChanges();
    await fixture.whenStable();
    const bulle = el.querySelector('[data-role="bulle"]')!;
    expect(bulle.textContent).toContain('lundi 1');
    expect(bulle.textContent).toContain('Deja venus');
    expect(bulle.textContent).toContain('GRAPHIQUE.TOTAL');
    expect(bulle.textContent).toMatch(/3\s*GRAPHIQUE\.TOTAL/);
    zone.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(el.querySelector('[data-role="bulle"]')).toBeNull();
  });

  it('le tableau donne les memes chiffres, sans les jours vides', () => {
    const { fixture, el } = monter();
    el.querySelector<HTMLButtonElement>('[data-action="tableau"]')!.click();
    fixture.detectChanges();
    const lignes = el.querySelectorAll('[data-role="table"] tbody tr');
    expect(lignes).toHaveLength(2);
    expect(lignes[0]!.textContent).toContain('lundi 1');
    expect(el.querySelector('.bb-graph__colonnes')).toBeNull();
  });

  it('rien sur la periode : un message', () => {
    const { fixture, el } = monter();
    fixture.componentInstance.points.set([{ etiquette: '1', detail: 'lundi 1', valeurs: [0, 0] }]);
    fixture.detectChanges();
    expect(el.querySelector('[data-role="rien"]')).not.toBeNull();
    expect(el.querySelector('.bb-graph__colonnes')).toBeNull();
  });
});

@Component({
  standalone: true,
  imports: [GraphiquePartsComponent, GraphiqueBarresComponent, GraphiquePyramideComponent],
  template: `
<app-graphique-parts titre="Mode" libelleNom="Mode" [parts]="parts" [enTableau]="enTableau()" />
<app-graphique-barres titre="Actes" libelleNom="Acte" libelleValeur="Nombre" libelleDetail="En ligne" [lignes]="barres" [enTableau]="enTableau()" />
<app-graphique-pyramide titre="Ages" libelleLigne="Age" libelleGauche="Femmes" libelleDroite="Hommes" [lignes]="pyramide" [enTableau]="enTableau()" />`,
})
class HoteAutres {
  readonly enTableau = signal(false);
  readonly parts: PartGraphique[] = [{ libelle: 'Cabinet', valeur: 19 }, { libelle: 'En ligne', valeur: 1 }];
  readonly barres: LigneBarres[] = [{ libelle: 'Consultations', valeur: 10, detail: 'dont 2 en ligne' }, { libelle: 'Soins', valeur: 4 }];
  readonly pyramide: LignePyramide[] = [{ libelle: '0-4 ans', gauche: 0, droite: 2 }, { libelle: '65+ ans', gauche: 3, droite: 1 }];
}

describe('les parts, les barres, la pyramide', () => {
  beforeEach(configurer);

  function monter() {
    const fixture = TestBed.createComponent(HoteAutres);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('la part s ecrit dans son bloc quand elle y tient ; le clavier donne le reste', () => {
    const { fixture, el } = monter();
    const blocs = el.querySelectorAll<HTMLElement>('.bb-graph__part');
    expect(blocs).toHaveLength(2);
    expect(blocs[0]!.textContent).toContain('95 %');
    expect(blocs[1]!.textContent!.trim()).toBe('');
    expect(blocs[1]!.getAttribute('aria-label')).toBe('En ligne : 1 (5 %)');
    blocs[1]!.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(el.querySelector('app-graphique-parts [data-role="bulle"]')!.textContent).toContain('En ligne');
  });

  it('la valeur au bout de chaque barre ; la pyramide, les plus ages en haut', () => {
    const { el } = monter();
    const barres = el.querySelectorAll('app-graphique-barres li');
    expect(barres[0]!.textContent).toContain('Consultations');
    expect(barres[0]!.textContent).toContain('10');
    const ages = el.querySelectorAll('.bb-graph__pyr-age');
    expect(ages[0]!.textContent).toContain('65+');
    // Une valeur a zero ne dessine pas de barre.
    expect(el.querySelectorAll('.bb-graph__pyr-barre')).toHaveLength(3);
  });

  it('en tableau : les memes chiffres', () => {
    const { fixture, el } = monter();
    fixture.componentInstance.enTableau.set(true);
    fixture.detectChanges();
    const tables = el.querySelectorAll('[data-role="table"]');
    expect(tables).toHaveLength(3);
    expect(tables[0]!.textContent).toContain('95 %');
    expect(tables[2]!.querySelectorAll('tbody tr')[1]!.textContent).toContain('4');
    expect(tables[1]!.querySelectorAll('thead th')).toHaveLength(3);
    expect(tables[1]!.textContent).toContain('dont 2 en ligne');
  });
});

@Component({
  standalone: true,
  imports: [GraphiqueChaleurComponent],
  template: `<app-graphique-chaleur titre="Affluence" libelleLigne="Jour" unite="visites" [lignes]="jours" [colonnes]="heures"
                                    [valeurs]="valeurs" [enTableau]="enTableau()" />`,
})
class HoteChaleur {
  readonly enTableau = signal(false);
  readonly jours = ['lundi', 'mardi'];
  readonly heures = Array.from({ length: 24 }, (_, h) => `${h}h`);
  readonly valeurs = [
    Array.from({ length: 24 }, (_, h) => (h === 8 ? 10 : h === 10 ? 1 : 0)),
    Array.from({ length: 24 }, (_, h) => (h === 9 ? 5 : 0)),
  ];
}

describe('la carte de chaleur', () => {
  beforeEach(configurer);

  it('de 8 h a 10 h seulement ; cinq marches ; la case vide a part', () => {
    const fixture = TestBed.createComponent(HoteChaleur);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const cols = [...el.querySelectorAll('.bb-graph__chaleur-col')].map((c) => c.textContent!.trim());
    expect(cols).toEqual(['8h', '9h', '10h']);
    const cases = [...el.querySelectorAll('.bb-graph__chaleur .bb-graph__case')].map((c) => c.getAttribute('data-marche'));
    // lundi : 10 (fonce), 0 (vide), 1 (clair) ; mardi : 0, 5 (a mi-chemin), 0.
    expect(cases).toEqual(['5', '0', '1', '0', '3', '0']);
  });

  it('la souris donne le nombre ; le tableau toutes les cases', () => {
    const fixture = TestBed.createComponent(HoteChaleur);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelectorAll<HTMLElement>('.bb-graph__chaleur .bb-graph__case')[0]!.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(el.querySelector('[data-role="bulle"]')!.textContent).toMatch(/lundi · 8h : 10\s+visites/);
    fixture.componentInstance.enTableau.set(true);
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-role="table"] tbody tr')).toHaveLength(2);
    expect(el.querySelectorAll('[data-role="table"] thead th')).toHaveLength(4);
  });
});

describe('les traductions', () => {
  it('chaque cle des graphiques existe en francais et en anglais', () => {
    const dossier = join(process.cwd(), 'src/app/shared/i18n');
    for (const langue of ['fr', 'en']) {
      const g = JSON.parse(readFileSync(join(dossier, `${langue}.json`), 'utf-8'))['GRAPHIQUE'];
      for (const cle of ['VOIR_TABLEAU', 'VOIR_GRAPHIQUE', 'RIEN', 'QUAND', 'TOTAL', 'NOMBRE', 'PART', 'MOINS', 'PLUS']) {
        expect(typeof g[cle], `${langue} GRAPHIQUE.${cle}`).toBe('string');
      }
    }
  });
});
