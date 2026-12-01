// L'import du stock par Excel (2026-12-01) : les colonnes se reconnaissent a
// leur titre ; une ligne fautive porte son erreur, elle n'est pas importee.
import { analyserTableur, lireDate } from './import-stock';

describe('lire le tableur du stock', () => {
  it('reconnait les colonnes a leur titre, meme sous une ligne de titre libre', () => {
    const { lignes, erreur } = analyserTableur([
      ['Inventaire du 01/12'],
      ['Désignation', 'Qté', 'N° lot', 'Péremption', "Prix d'achat", 'Code-barres'],
      ['Doliprane 500 mg', '12', 'L123', '31/12/2027', '1 500', '3400930000017'],
      ['', '', '', '', '', ''],
      ['Zinc 20 mg', '0', '', '', '', ''],
      ['', '5', '', '', '', ''],
      ['Amoxicilline', '3', '', '13/2027', '', ''],
    ]);
    expect(erreur).toBeUndefined();
    expect(lignes[0]).toEqual({
      numero: 3, libelle: 'Doliprane 500 mg', codeBarres: '3400930000017', amm: '', quantite: 12,
      numeroLot: 'L123', datePeremption: '2027-12-31', prixAchatGnf: 1500, erreur: null,
    });
    expect(lignes.map((l) => [l.numero, l.erreur])).toEqual([[3, null], [5, 'QUANTITE'], [6, 'SANS_PRODUIT'], [7, 'DATE']]);
  });

  it('refuse un fichier sans colonne de quantite ou de produit', () => {
    expect(analyserTableur([['Nom', 'Prix'], ['A', '1']]).erreur).toBe('COLONNES_INTROUVABLES');
  });

  it('lit les dates d Excel, francaises, ISO et mois/annee', () => {
    expect(lireDate('46388')).toBe('2027-01-01');
    expect(lireDate('05/03/2028')).toBe('2028-03-05');
    expect(lireDate('2028-03-05')).toBe('2028-03-05');
    expect(lireDate('02/2028')).toBe('2028-02-29');
    expect(lireDate('31/02/2028')).toBeNull();
    expect(lireDate('')).toBeNull();
  });
});
