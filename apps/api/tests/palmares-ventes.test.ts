// Le palmares des ventes d'une officine (2026-11-28).
//
// Ce que ce fichier tient :
//   - le comptoir paye et les ordonnances delivrees comptent ; une vente
//     annulee et un refus de delivrance, non ;
//   - l'argent est celui reellement encaisse, additionne sur les deux sources ;
//   - les classements : plus vendus, plus rentables, moins vendus (parmi ceux
//     qui se vendent) ; ce qui dort est a part, les plus couteux d'abord ;
//   - la periode, la famille et le rayon filtrent, dans l'officine seulement.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    ligneVente: { groupBy: jest.fn() },
    acteDelivrance: { groupBy: jest.fn() },
    stock: { findMany: jest.fn() },
    // EF-08-07 : sans remboursement par defaut ; de simples fonctions, que resetAllMocks ne vide pas.
    remboursementVente: { groupBy: async () => [], findMany: async () => [], create: async () => ({}) },
  },
}));
jest.mock('../src/services/pharmacien.service', () => ({
  getPharmacienAvecStructure: jest.fn().mockResolvedValue({ idStructure: 'officine-A' }),
}));

import { palmaresVentes, ventesParProduit } from '../src/services/palmares-ventes.service';
import { palmaresQuerySchema } from '../src/validators/api.schemas';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { ligneVente: { groupBy: M }; acteDelivrance: { groupBy: M }; stock: { findMany: M } };
};

const MAINTENANT = new Date('2026-11-28T12:00:00.000Z');

function stock(id: string, libelle: string, quantite: number, prix: number, sur: Record<string, unknown> = {}) {
  return {
    quantite, unite: 'boite', margeGnf: 0, rayon: null,
    medicament: { id, libelle, categorie: 'MEDICAMENT', forme: null, dosage: null, prixUnitaireGnf: prix },
    ...sur,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.ligneVente.groupBy.mockResolvedValue([]);
  prisma.acteDelivrance.groupBy.mockResolvedValue([]);
  prisma.stock.findMany.mockResolvedValue([]);
});

describe('ce qui compte comme vendu', () => {
  it('le comptoir paye et les delivrances, additionnes produit par produit', async () => {
    prisma.ligneVente.groupBy.mockResolvedValue([{ idMedicament: 'doli', _sum: { quantite: 5, montantGnf: 25000 } }]);
    prisma.acteDelivrance.groupBy.mockResolvedValue([{ idMedicamentDelivre: 'doli', _sum: { quantite: 2, montantGnf: 10000 } }]);
    const ventes = await ventesParProduit('officine-A', new Date('2026-11-01'));
    expect(ventes.get('doli')).toEqual({ quantite: 7, montant: 35000 });
  });

  it('seulement les ventes payees de l officine, et pas les refus', async () => {
    const depuis = new Date('2026-11-01');
    await ventesParProduit('officine-A', depuis);
    expect(prisma.ligneVente.groupBy.mock.calls[0][0].where).toEqual({
      vente: { idStructure: 'officine-A', statut: 'PAYEE', creeLe: { gte: depuis } },
    });
    expect(prisma.acteDelivrance.groupBy.mock.calls[0][0].where).toEqual({
      idStructure: 'officine-A', acteLe: { gte: depuis }, quantite: { gt: 0 },
    });
  });
});

describe('les classements', () => {
  beforeEach(() => {
    prisma.stock.findMany.mockResolvedValue([
      stock('doli', 'Doliprane 500 mg', 40, 5000),
      stock('amox', 'Amoxicilline 500 mg', 10, 15000),
      stock('zinc', 'Zinc 20 mg', 30, 3000),
      stock('lait', 'Guigoz 1er âge', 6, 90000),
      stock('vide', 'Produit epuise', 0, 1000),
    ]);
    prisma.ligneVente.groupBy.mockResolvedValue([
      { idMedicament: 'doli', _sum: { quantite: 50, montantGnf: 250000 } },
      { idMedicament: 'amox', _sum: { quantite: 20, montantGnf: 300000 } },
      { idMedicament: 'zinc', _sum: { quantite: 2, montantGnf: 6000 } },
    ]);
  });

  it('plus vendus en quantite, plus rentables en argent', async () => {
    const p = await palmaresVentes('pharma-1', { jours: 30 }, MAINTENANT);
    expect(p.plusVendus.map((l) => l.idMedicament)).toEqual(['doli', 'amox', 'zinc']);
    expect(p.plusRentables.map((l) => l.idMedicament)).toEqual(['amox', 'doli', 'zinc']);
    expect(p.moinsVendus.map((l) => l.idMedicament)).toEqual(['zinc', 'amox', 'doli']);
  });

  it('ce qui dort : en rayon, jamais vendu, les plus couteux d abord ; un produit epuise ne dort pas', async () => {
    const p = await palmaresVentes('pharma-1', { jours: 30 }, MAINTENANT);
    expect(p.dormants.map((l) => l.idMedicament)).toEqual(['lait']);
    expect(p.nombreDormants).toBe(1);
    expect(p.valeurDormanteGnf).toBe(6 * 90000);
  });

  it('les totaux : argent encaisse, unites, produits vendus et suivis', async () => {
    const p = await palmaresVentes('pharma-1', { jours: 30 }, MAINTENANT);
    expect(p.totaux).toEqual({ chiffreGnf: 556000, quantiteVendue: 72, produitsVendus: 3, produitsSuivis: 5 });
    expect(p.jours).toBe(30);
    expect(p.depuis).toBe('2026-10-29T12:00:00.000Z');
  });

  it('la valeur du stock compte la marge de l officine', async () => {
    prisma.stock.findMany.mockResolvedValue([stock('lait', 'Guigoz', 2, 90000, { margeGnf: 5000 })]);
    const p = await palmaresVentes('pharma-1', { jours: 30 }, MAINTENANT);
    expect(p.dormants[0].valeurStockGnf).toBe(2 * 95000);
  });
});

describe('les filtres', () => {
  it('la periode recule la date de depart', async () => {
    await palmaresVentes('pharma-1', { jours: 7 }, MAINTENANT);
    expect(prisma.ligneVente.groupBy.mock.calls[0][0].where.vente.creeLe.gte).toEqual(new Date('2026-11-21T12:00:00.000Z'));
  });

  it('famille et rayon, toujours dans l officine du pharmacien', async () => {
    await palmaresVentes('pharma-1', { jours: 30, categorie: 'LAIT_INFANTILE', idRayon: 'r1' }, MAINTENANT);
    expect(prisma.stock.findMany.mock.calls[0][0].where).toEqual({
      idStructure: 'officine-A',
      medicament: { estActif: true, categorie: 'LAIT_INFANTILE' },
      idRayon: 'r1',
    });
  });

  it('« sans rayon » cherche les produits non ranges', async () => {
    await palmaresVentes('pharma-1', { jours: 30, idRayon: 'SANS' }, MAINTENANT);
    expect(prisma.stock.findMany.mock.calls[0][0].where.idRayon).toBeNull();
  });

  it('la requete : 30 jours par defaut, seulement 7, 30 ou 90', () => {
    expect(palmaresQuerySchema.parse({})).toEqual({ jours: 30 });
    expect(palmaresQuerySchema.parse({ jours: '7' }).jours).toBe(7);
    expect(palmaresQuerySchema.safeParse({ jours: '15' }).success).toBe(false);
    expect(palmaresQuerySchema.safeParse({ categorie: 'INCONNUE' }).success).toBe(false);
  });
});
