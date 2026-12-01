// L'import du stock par Excel (2026-12-01) : chaque ligne est retrouvee dans
// le catalogue par code-barres de l'officine, puis AMM, puis nom exact. Un
// nom porte par deux produits ne designe personne.
jest.mock('../src/config/prisma', () => ({
  prisma: { utilisateur: { findUnique: jest.fn() }, stock: { findMany: jest.fn() }, medicament: { findMany: jest.fn() } },
}));
type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { utilisateur: { findUnique: M }; stock: { findMany: M }; medicament: { findMany: M } };
};
import { rapprocherProduits } from '../src/services/import-stock.service';

const TITULAIRE = { userId: 'tit-1', role: 'PHARMACIEN' } as never;

describe('rapprocher les produits du fichier', () => {
  it('par code-barres, puis AMM, puis nom exact ; un nom en double ou inconnu ne trouve rien', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'off-1' });
    prisma.stock.findMany.mockResolvedValue([{ codeBarres: '3400930000017', medicament: { id: 'm-doli', libelle: 'Doliprane 500 mg' } }]);
    prisma.medicament.findMany
      .mockResolvedValueOnce([{ id: 'm-amox', libelle: 'Amoxicilline 500 mg', numeroAmm: 'GN-123' }])
      .mockResolvedValueOnce([
        { id: 'm-zinc', libelle: 'Zinc 20 mg' },
        { id: 'm-vit1', libelle: 'Vitamine C' }, { id: 'm-vit2', libelle: 'VITAMINE C' },
      ]);

    const r = await rapprocherProduits(TITULAIRE, [
      { codeBarres: '3400930000017' },
      { amm: 'gn-123' },
      { libelle: ' zinc 20 MG ' },
      { libelle: 'Vitamine C' },
      { libelle: 'Inconnu' },
    ]);
    expect(r).toEqual([
      { idMedicament: 'm-doli', libelle: 'Doliprane 500 mg', par: 'CODE_BARRES' },
      { idMedicament: 'm-amox', libelle: 'Amoxicilline 500 mg', par: 'AMM' },
      { idMedicament: 'm-zinc', libelle: 'Zinc 20 mg', par: 'NOM' },
      { idMedicament: null, libelle: null, par: null },
      { idMedicament: null, libelle: null, par: null },
    ]);
    // Le code-barres se cherche dans le stock de CETTE officine seulement.
    expect(prisma.stock.findMany.mock.calls[0][0].where).toMatchObject({ idStructure: 'off-1' });
  });
});
