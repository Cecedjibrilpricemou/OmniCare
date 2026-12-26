// Les propositions de la recherche publique, pendant la frappe (2026-12-26).
//
// Ce qui est verrouille ici : les noms qui commencent par la saisie passent
// en premier, une faute de frappe propose les noms proches avec `trouve` a
// faux, un produit reglemente ou hors stock n'est jamais propose, et la liste
// des noms n'est relue qu'une fois pendant la duree du cache.
import { distance, suggererRecherche, viderCacheSuggestions } from '../src/services/suggestions-recherche.service';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    medicament: { findMany: jest.fn() },
    structureSante: { findMany: jest.fn() },
  },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { prisma } = require('../src/config/prisma') as {
  prisma: { medicament: { findMany: jest.Mock }; structureSante: { findMany: jest.Mock } };
};

const MEDICAMENTS = [
  { libelle: 'Paracétamol 500 mg', nomCommercial: 'Doliprane', dci: 'Paracétamol' },
  { libelle: 'Amoxicilline 500 mg', nomCommercial: null, dci: 'Amoxicilline' },
  { libelle: 'Sirop contre la toux', nomCommercial: null, dci: null },
];
const STRUCTURES = [
  { id: 's1', nom: 'Clinique Pasteur', type: 'CLINIQUE', prefecture: 'Conakry' },
  { id: 's2', nom: 'Pharmacie du Port', type: 'PHARMACIE', prefecture: 'Conakry' },
  { id: 's3', nom: 'Hôpital de Kindia', type: 'HOPITAL_PREF', prefecture: 'Kindia' },
];

beforeEach(() => {
  viderCacheSuggestions();
  prisma.medicament.findMany.mockReset().mockResolvedValue(MEDICAMENTS);
  prisma.structureSante.findMany.mockReset().mockResolvedValue(STRUCTURES);
});

describe('distance entre deux mots', () => {
  it('compte une lettre en trop, en moins, remplacee ou intervertie', () => {
    expect(distance('paracetamol', 'paracetamol', 3)).toBe(0);
    expect(distance('paracetmol', 'paracetamol', 3)).toBe(1);
    expect(distance('paracetamoll', 'paracetamol', 3)).toBe(1);
    expect(distance('paracetamel', 'paracetamol', 3)).toBe(1);
    expect(distance('paractemaol', 'paracetamol', 3)).toBe(2);
    expect(distance('praacetamol', 'paracetamol', 3)).toBe(1);
  });

  it('s arrete au plafond', () => {
    expect(distance('abc', 'xyzuvw', 1)).toBe(2);
    expect(distance('clinique', 'pharmacie', 2)).toBe(3);
  });
});

describe('les propositions pendant la frappe', () => {
  it('propose les produits et les structures qui commencent par la saisie', async () => {
    const r = await suggererRecherche('pa');
    expect(r.trouve).toBe(true);
    expect(r.suggestions.map((s) => s.libelle)).toEqual(expect.arrayContaining(['Paracétamol 500 mg']));
    // « Pasteur » : un mot du nom commence par la saisie.
    expect(r.suggestions.map((s) => s.libelle)).toEqual(expect.arrayContaining(['Clinique Pasteur']));
  });

  it('ignore les accents et la casse', async () => {
    const r = await suggererRecherche('HOPITAL');
    expect(r.trouve).toBe(true);
    expect(r.suggestions[0]).toMatchObject({ type: 'STRUCTURE', libelle: 'Hôpital de Kindia', id: 's3', typeStructure: 'HOPITAL_PREF', detail: 'Kindia' });
  });

  it('trouve un produit par son nom commercial, avec sa molecule en detail', async () => {
    const r = await suggererRecherche('doli');
    expect(r.suggestions).toEqual([{ type: 'PRODUIT', libelle: 'Doliprane', id: null, typeStructure: null, detail: 'Paracétamol' }]);
  });

  it('le nom qui commence par la saisie passe avant celui qui la contient', async () => {
    prisma.medicament.findMany.mockResolvedValue([
      { libelle: 'Vitamine C', nomCommercial: null, dci: null },
      { libelle: 'Complexe vitamine B', nomCommercial: null, dci: null },
      { libelle: 'Multivitamines', nomCommercial: null, dci: null },
    ]);
    const r = await suggererRecherche('vitamine', 'produits');
    expect(r.suggestions.map((s) => s.libelle)).toEqual(['Vitamine C', 'Complexe vitamine B', 'Multivitamines']);
  });

  it('une faute de frappe : trouve a faux, et les noms les plus proches', async () => {
    const r = await suggererRecherche('paracetmol');
    expect(r.trouve).toBe(false);
    expect(r.suggestions[0]).toMatchObject({ type: 'PRODUIT', libelle: 'Paracétamol 500 mg' });

    const s = await suggererRecherche('pharmasie du port', 'structures');
    expect(s.trouve).toBe(false);
    expect(s.suggestions[0]).toMatchObject({ libelle: 'Pharmacie du Port', id: 's2' });
  });

  it('un debut de nom mal tape trouve aussi le nom proche', async () => {
    const r = await suggererRecherche('amoxicilin');
    expect(r.trouve).toBe(false);
    expect(r.suggestions.map((s) => s.libelle)).toContain('Amoxicilline 500 mg');
  });

  it('rien de proche : trouve a faux et une liste vide', async () => {
    const r = await suggererRecherche('zzzzzz');
    expect(r).toEqual({ trouve: false, suggestions: [] });
  });

  it('la portee limite aux produits ou aux structures', async () => {
    const produits = await suggererRecherche('p', 'produits');
    expect(produits).toEqual({ trouve: false, suggestions: [] }); // une seule lettre
    const seulementProduits = await suggererRecherche('pa', 'produits');
    expect(seulementProduits.suggestions.every((s) => s.type === 'PRODUIT')).toBe(true);
    const seulementStructures = await suggererRecherche('pa', 'structures');
    expect(seulementStructures.suggestions.every((s) => s.type === 'STRUCTURE')).toBe(true);
  });

  it('ne demande que les produits publics en stock, et les structures qui recoivent du public', async () => {
    await suggererRecherche('pa');
    const filtreProduits = prisma.medicament.findMany.mock.calls[0][0].where;
    expect(filtreProduits).toMatchObject({
      estActif: true,
      estReglemente: false,
      stocks: { some: { quantite: { gt: 0 }, structure: { is: { type: 'PHARMACIE', estActive: true } } } },
    });
    const filtreStructures = prisma.structureSante.findMany.mock.calls[0][0].where;
    expect(filtreStructures).toMatchObject({ estActive: true, supprimeeLe: null });
    expect(filtreStructures.type.in).not.toContain('ASSURANCE');
  });

  it('un meme nom vendu par plusieurs officines n est propose qu une fois', async () => {
    prisma.medicament.findMany.mockResolvedValue([
      { libelle: 'Ibuprofène 400 mg', nomCommercial: null, dci: 'Ibuprofène' },
      { libelle: 'Ibuprofene 400 mg', nomCommercial: null, dci: 'Ibuprofène' },
    ]);
    const r = await suggererRecherche('ibu', 'produits');
    expect(r.suggestions).toHaveLength(1);
  });

  it('la liste des noms n est relue qu une fois pendant la duree du cache', async () => {
    await suggererRecherche('pa');
    await suggererRecherche('par');
    await suggererRecherche('para');
    expect(prisma.medicament.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.structureSante.findMany).toHaveBeenCalledTimes(1);
  });

  it('au plus huit propositions', async () => {
    prisma.medicament.findMany.mockResolvedValue(
      Array.from({ length: 20 }, (_, i) => ({ libelle: `Produit ${i}`, nomCommercial: null, dci: null })),
    );
    const r = await suggererRecherche('produit', 'produits');
    expect(r.suggestions).toHaveLength(8);
  });
});
