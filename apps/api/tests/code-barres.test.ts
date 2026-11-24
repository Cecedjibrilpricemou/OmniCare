// Le code-barres du reçu (Code 128, jeu B). Une seule erreur dans la table et
// la douchette lit autre chose, ou rien : ces tests tiennent les invariants de
// la norme, qui trahissent une faute de frappe.
import { ARRET_CODE128, MOTIFS_CODE128, codeBarresSvg, valeursCode128B } from '../src/utils/code-barres';

const somme = (motif: string) => [...motif].reduce((s, c) => s + Number(c), 0);
const barres = (motif: string) => [...motif].filter((_, i) => i % 2 === 0).reduce((s, c) => s + Number(c), 0);

describe('la table Code 128', () => {
  it('compte 106 symboles, plus l arret', () => {
    expect(MOTIFS_CODE128).toHaveLength(106);
  });

  it('chaque symbole fait 11 modules, l arret 13', () => {
    for (const m of MOTIFS_CODE128) expect(somme(m)).toBe(11);
    expect(somme(ARRET_CODE128)).toBe(13);
  });

  it('les barres de chaque symbole totalisent un nombre pair de modules (controle de parite de la norme)', () => {
    for (const m of MOTIFS_CODE128) expect(barres(m) % 2).toBe(0);
  });

  it('aucun symbole en double', () => {
    expect(new Set(MOTIFS_CODE128).size).toBe(106);
  });

  it('les departs A, B, C sont ceux de la norme', () => {
    expect(MOTIFS_CODE128.slice(103)).toEqual(['211412', '211214', '211232']);
  });
});

describe('le codage', () => {
  it('depart B, les caracteres, puis la cle modulo 103', () => {
    // « A » = 33, « 1 » = 17 ; cle = (104 + 33x1 + 17x2) mod 103 = 171 mod 103 = 68.
    expect(valeursCode128B('A1')).toEqual([104, 33, 17, 68]);
  });

  it('le numero d un reçu se code', () => {
    const v = valeursCode128B('VE-2026-000123');
    expect(v[0]).toBe(104);
    expect(v).toHaveLength(14 + 2);
  });

  it('refuse un caractere hors du jeu B', () => {
    expect(() => valeursCode128B('é')).toThrow(/jeu B/);
  });

  it('dessine une barre par module noir, et aucune injection dans le libelle', () => {
    const svg = codeBarresSvg('A1"<x>');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).not.toContain('<x>');
    // depart + 6 caracteres + cle = 8 symboles de 3 barres, l'arret en a 4.
    expect((svg.match(/<rect /g) ?? []).length).toBe(8 * 3 + 4);
  });
});
