// 2026-12-26 : la couverture produit par produit, fixee par la compagnie.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    medicament: { findMany: jest.fn(), findFirst: jest.fn() },
    produitCouvertureAssureur: { findMany: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() },
  },
}));
jest.mock('../src/services/assurance.service', () => ({ assureurDe: jest.fn(async () => ({ id: 'as-1' })) }));

import { fixerProduitCouverture, rechercherProduits, retirerProduitCouverture } from '../src/services/couverture-produits.service';
import { NotFoundError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const agent = { userId: 'u-as', role: 'ASSUREUR' } as unknown as JwtPayload;

beforeEach(() => {
  jest.clearAllMocks();
  prisma.produitCouvertureAssureur.findMany.mockResolvedValue([]);
  prisma.medicament.findFirst.mockResolvedValue({ id: 'm-1' });
});

describe('couverture produit par produit', () => {
  it('cherche dans le catalogue national seulement, et montre la regle deja fixee', async () => {
    prisma.medicament.findMany.mockResolvedValue([{ id: 'm-1', libelle: 'Brosse a dents', dci: null, forme: null, dosage: null, categorie: 'HYGIENE' }]);
    prisma.produitCouvertureAssureur.findMany.mockResolvedValue([{ idMedicament: 'm-1', exclu: true, tauxPourcent: null }]);
    const r = await rechercherProduits(agent, 'Brosse');
    expect(prisma.medicament.findMany.mock.calls[0]![0].where).toMatchObject({ idStructure: null, estActif: true });
    expect(r[0]!.regle).toEqual({ exclu: true, tauxPourcent: null });
    expect(await rechercherProduits(agent, 'a')).toEqual([]);
  });

  it('un produit exclu n a pas de taux ; un taux hors bornes est refuse', async () => {
    await fixerProduitCouverture(agent, 'm-1', { exclu: true, tauxPourcent: 50, motif: ' pas un soin ' });
    expect(prisma.produitCouvertureAssureur.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { idAssureur_idMedicament: { idAssureur: 'as-1', idMedicament: 'm-1' } },
      create: expect.objectContaining({ exclu: true, tauxPourcent: null, motif: 'pas un soin', idCreePar: 'u-as' }),
    }));
    await expect(fixerProduitCouverture(agent, 'm-1', { exclu: false, tauxPourcent: 150 })).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse un produit local d une officine ou inconnu', async () => {
    prisma.medicament.findFirst.mockResolvedValue(null);
    await expect(fixerProduitCouverture(agent, 'm-local', { exclu: true })).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.medicament.findFirst).toHaveBeenCalledWith({ where: { id: 'm-local', idStructure: null }, select: { id: true } });
  });

  it('retirer rend le produit a sa categorie, et seulement chez sa compagnie', async () => {
    prisma.produitCouvertureAssureur.deleteMany.mockResolvedValue({ count: 1 });
    await retirerProduitCouverture(agent, 'm-1');
    expect(prisma.produitCouvertureAssureur.deleteMany).toHaveBeenCalledWith({ where: { idAssureur: 'as-1', idMedicament: 'm-1' } });
    prisma.produitCouvertureAssureur.deleteMany.mockResolvedValue({ count: 0 });
    await expect(retirerProduitCouverture(agent, 'm-2')).rejects.toBeInstanceOf(NotFoundError);
  });
});
