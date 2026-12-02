// Le nom lu sur une facture, rapproche d'un produit du catalogue.
//
// Ce que ce fichier tient : un nom de facture abrege ou mal lu retrouve son
// produit ; un dosage different n'est pas le meme produit ; un nom inconnu ne
// propose rien ; deux produits trop proches laissent le choix « a verifier ».
import { motsDe, rapprocher, ressemblance } from '../src/services/rapprochement-produit.service';

const CATALOGUE = [
  { id: 'para500', libelle: 'Paracétamol 500 mg', dci: 'paracétamol', dosage: '500 mg', forme: 'comprimé' },
  { id: 'para1g', libelle: 'Paracétamol 1 g', dci: 'paracétamol', dosage: '1 g', forme: 'comprimé' },
  { id: 'amox500', libelle: 'Amoxicilline 500 mg gélule', dci: 'amoxicilline', dosage: '500 mg', forme: 'gélule' },
  { id: 'sro', libelle: 'Sels de réhydratation orale', dci: null, forme: 'sachet' },
  { id: 'lait1', libelle: 'Lait infantile 1er âge 400 g', dci: null },
];

describe('les mots', () => {
  it('« 500 mg » et « 500MG » sont le meme mot, sans accents ni conditionnement', () => {
    expect(motsDe('Amoxicilline 500 mg GEL B/12')).toEqual(['amoxicilline', '500mg']);
    expect(motsDe('Artéméther/luméfantrine, cp, boîte de 24')).toEqual(['artemether', 'lumefantrine']);
    expect(motsDe('AMOXICILLINE 500MG')).toEqual(['amoxicilline', '500mg']);
  });
});

describe('le rapprochement', () => {
  it.each([
    ['AMOXICILLINE 500MG GEL B/12', 'amox500'],
    ['Paracétamol 500 mg cp B/20', 'para500'],
    ['PARACETAMOL 1G CPR', 'para1g'],
    ['Paracetamo1 500mg', 'para500'], // un « l » lu comme « 1 »
    ['Lait infantile 1er âge 400g', 'lait1'],
  ])('« %s » est %s', (lu, attendu) => {
    expect(rapprocher(lu, CATALOGUE).idMedicament).toBe(attendu);
  });

  it("un dosage different n'est pas le meme produit", () => {
    expect(ressemblance('Paracétamol 500 mg', 'Paracétamol 1 g')).toBeLessThan(ressemblance('Paracétamol 500 mg', 'Paracétamol 500 mg'));
  });

  it("le nom du produit passe avant celui de sa molecule : Amoxicilline n'est pas le Clamoxyl", () => {
    // Constate sur la base de demonstration : les deux contiennent de
    // l'amoxicilline 500 mg, mais la facture nomme le premier.
    const catalogue = [
      { id: 'clamoxyl', libelle: 'Clamoxyl 500mg', dci: 'amoxicilline', dosage: '500mg', forme: 'gelule' },
      { id: 'amox', libelle: 'Amoxicilline 500 mg', dci: 'amoxicilline', dosage: '500 mg', forme: 'gélule' },
    ];
    expect(rapprocher('Amoxicilline 500 mg gélule B/12', catalogue).idMedicament).toBe('amox');
    // Une specialite nommee par sa seule molecule reste trouvee.
    expect(rapprocher('Amoxicilline 500 mg gélule B/12', [catalogue[0]!]).idMedicament).toBe('clamoxyl');
  });

  it('un nom sans rapport ne propose rien, et le dit', () => {
    expect(rapprocher('Seringue 5 ml stérile', CATALOGUE)).toMatchObject({ idMedicament: null, incertain: true });
  });

  it('un nom exact est sur', () => {
    expect(rapprocher('Amoxicilline 500 mg gélule', CATALOGUE)).toMatchObject({ idMedicament: 'amox500', incertain: false });
  });

  it('sans dosage lu, les deux paracetamols sont trop proches : a verifier', () => {
    expect(rapprocher('PARACETAMOL', CATALOGUE).incertain).toBe(true);
  });

  it('un catalogue vide ne propose rien', () => {
    expect(rapprocher('Paracétamol', [])).toEqual({ idMedicament: null, score: 0, incertain: true });
  });
});
