// PH2 (2026-12-26) : l'inventaire de l'officine.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn() },
    rayonOfficine: { findFirst: jest.fn() },
    inventaire: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    ligneInventaire: { createMany: jest.fn(), update: jest.fn() },
    lotStock: { findMany: jest.fn(), updateMany: jest.fn() },
    stock: { update: jest.fn() },
    mouvementStock: { create: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'IV-2026-000001') }));

import { annuler, compter, historique, ouvrirInventaire, valider } from '../src/services/inventaire.service';
import { ConflictError, NotFoundError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M }; rayonOfficine: { findFirst: M };
    inventaire: { findFirst: M; findMany: M; create: M; updateMany: M }; ligneInventaire: { createMany: M; update: M };
    lotStock: { findMany: M; updateMany: M }; stock: { update: M }; mouvementStock: { create: M };
  };
};
const titulaire = { userId: 'u-tit', role: 'PHARMACIEN' } as unknown as JwtPayload;
const MAINTENANT = new Date('2026-12-26T18:00:00Z');

const ligne = (id: string, figee: number, comptee: number | null, motif: string | null = null) => ({
  id, idLot: `lot-${id}`, quantiteFigee: figee, quantiteComptee: comptee, motifEcart: motif,
  lot: { numeroLot: `N${id}`, datePeremption: null, prixAchatGnf: 1000, idStock: `st-${id}`, stock: { unite: 'boite', idMedicament: `m-${id}`, medicament: { libelle: `Produit ${id}` } } },
});
const feuille = (lignes: ReturnType<typeof ligne>[], statut = 'OUVERT') => ({
  id: 'iv-1', numero: 'IV-2026-000001', libelle: 'Toute la pharmacie', statut, ouvertLe: MAINTENANT, closLe: null, idStructure: 'ph-1',
  ouvertPar: { prenom: 'Aminata', nom: 'Diallo' }, closPar: null, lignes,
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-1' });
  prisma.inventaire.create.mockResolvedValue({ id: 'iv-1' });
  prisma.inventaire.updateMany.mockResolvedValue({ count: 1 });
  prisma.lotStock.findMany.mockResolvedValue([{ id: 'lot-a', quantite: 10 }, { id: 'lot-b', quantite: 4 }]);
  prisma.lotStock.updateMany.mockResolvedValue({ count: 1 });
});

describe('ouvrirInventaire', () => {
  it('fige les lots du perimetre', async () => {
    prisma.inventaire.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(feuille([ligne('a', 10, null)]));
    const v = await ouvrirInventaire(titulaire, { perimetre: 'TOUT' });
    expect(prisma.lotStock.findMany.mock.calls[0][0].where).toEqual({ quantite: { gt: 0 }, stock: { idStructure: 'ph-1' } });
    expect(prisma.ligneInventaire.createMany.mock.calls[0][0].data).toEqual([
      { idInventaire: 'iv-1', idLot: 'lot-a', quantiteFigee: 10 }, { idInventaire: 'iv-1', idLot: 'lot-b', quantiteFigee: 4 },
    ]);
    expect(v).toMatchObject({ numero: 'IV-2026-000001', lignes: 1, comptees: 0 });
  });

  it('par rayon ou par categorie', async () => {
    prisma.rayonOfficine.findFirst.mockResolvedValueOnce({ id: 'r-1', nom: 'Bebe' });
    prisma.inventaire.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(feuille([]));
    await ouvrirInventaire(titulaire, { perimetre: 'RAYON', valeur: 'r-1' });
    expect(prisma.lotStock.findMany.mock.calls[0][0].where.stock).toEqual({ idStructure: 'ph-1', idRayon: 'r-1' });
    expect(prisma.inventaire.create.mock.calls[0][0].data).toMatchObject({ perimetre: 'RAYON', valeur: 'r-1', libelle: 'Rayon Bebe' });

    prisma.inventaire.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(feuille([]));
    await ouvrirInventaire(titulaire, { perimetre: 'CATEGORIE', valeur: 'LAIT_INFANTILE' });
    expect(prisma.lotStock.findMany.mock.calls[1][0].where.stock).toEqual({ idStructure: 'ph-1', medicament: { categorie: 'LAIT_INFANTILE' } });
  });

  it('refuse : un inventaire deja ouvert, un rayon d une autre officine, une categorie inconnue, rien en stock', async () => {
    prisma.inventaire.findFirst.mockResolvedValueOnce({ numero: 'IV-2026-000009' });
    await expect(ouvrirInventaire(titulaire, { perimetre: 'TOUT' })).rejects.toBeInstanceOf(ConflictError);
    prisma.rayonOfficine.findFirst.mockResolvedValueOnce(null);
    await expect(ouvrirInventaire(titulaire, { perimetre: 'RAYON', valeur: 'r-9' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(ouvrirInventaire(titulaire, { perimetre: 'CATEGORIE', valeur: 'BIJOUX' })).rejects.toBeInstanceOf(ValidationError);
    prisma.inventaire.findFirst.mockResolvedValueOnce(null);
    prisma.lotStock.findMany.mockResolvedValueOnce([]);
    await expect(ouvrirInventaire(titulaire, { perimetre: 'TOUT' })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.inventaire.create).not.toHaveBeenCalled();
  });
});

describe('compter', () => {
  it('enregistre le compte ; un ecart demande un motif ; null efface', async () => {
    prisma.inventaire.findFirst.mockResolvedValue(feuille([ligne('a', 10, null), ligne('b', 4, 4)]));
    await expect(compter(titulaire, 'iv-1', { lignes: [{ idLigne: 'a', quantiteComptee: 8 }] }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await compter(titulaire, 'iv-1', { lignes: [{ idLigne: 'a', quantiteComptee: 8, motifEcart: ' casse ' }, { idLigne: 'b', quantiteComptee: null }] }, MAINTENANT);
    expect(prisma.ligneInventaire.update.mock.calls[0][0]).toEqual({ where: { id: 'a' }, data: { quantiteComptee: 8, motifEcart: 'casse', compteLe: MAINTENANT, idComptePar: 'u-tit' } });
    expect(prisma.ligneInventaire.update.mock.calls[1][0].data).toEqual({ quantiteComptee: null, motifEcart: null, compteLe: null, idComptePar: null });
  });

  it('refuse sur un inventaire clos ou une ligne d un autre inventaire', async () => {
    prisma.inventaire.findFirst.mockResolvedValueOnce(feuille([ligne('a', 10, null)], 'VALIDE'));
    await expect(compter(titulaire, 'iv-1', { lignes: [{ idLigne: 'a', quantiteComptee: 10 }] })).rejects.toBeInstanceOf(ConflictError);
    prisma.inventaire.findFirst.mockResolvedValueOnce(feuille([ligne('a', 10, null)]));
    await expect(compter(titulaire, 'iv-1', { lignes: [{ idLigne: 'z', quantiteComptee: 10 }] })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('valider', () => {
  it('applique les ecarts par difference, laisse les lignes non comptees et sans ecart', async () => {
    prisma.inventaire.findFirst.mockResolvedValue(feuille([ligne('a', 10, 8, 'casse'), ligne('b', 4, 6, 'trouve en reserve'), ligne('c', 5, 5), ligne('d', 3, null)]));
    const v = await valider(titulaire, 'iv-1', MAINTENANT);
    expect(prisma.inventaire.updateMany).toHaveBeenCalledWith({ where: { id: 'iv-1', statut: 'OUVERT' }, data: { statut: 'VALIDE', closLe: MAINTENANT, idClosPar: 'u-tit' } });
    expect(prisma.lotStock.updateMany.mock.calls).toEqual([
      [{ where: { id: 'lot-a', quantite: { gte: 2 } }, data: { quantite: { increment: -2 } } }],
      [{ where: { id: 'lot-b' }, data: { quantite: { increment: 2 } } }],
    ]);
    expect(prisma.stock.update).toHaveBeenCalledTimes(2);
    expect(prisma.mouvementStock.create.mock.calls[0][0].data).toMatchObject({ type: 'AJUSTEMENT', quantite: -2, reference: 'iv-1', motif: 'Inventaire IV-2026-000001 : casse' });
    expect(v).toMatchObject({ ecarts: 2, valeurEcartsGnf: 0, comptees: 3 });
  });

  it('refuse : rien de compte ; un lot qui n a plus de quoi retirer l ecart ; deja clos', async () => {
    prisma.inventaire.findFirst.mockResolvedValueOnce(feuille([ligne('a', 10, null)]));
    await expect(valider(titulaire, 'iv-1')).rejects.toBeInstanceOf(ValidationError);
    prisma.inventaire.findFirst.mockResolvedValueOnce(feuille([ligne('a', 10, 1, 'vole')]));
    prisma.lotStock.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(valider(titulaire, 'iv-1')).rejects.toBeInstanceOf(ConflictError);
    prisma.inventaire.findFirst.mockResolvedValueOnce(feuille([ligne('a', 10, 9, 'x')]));
    prisma.inventaire.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(valider(titulaire, 'iv-1')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('annuler et historique', () => {
  it('annule sans toucher au stock ; l historique resume', async () => {
    prisma.inventaire.findFirst.mockResolvedValue(feuille([ligne('a', 10, 7, 'x')]));
    await annuler(titulaire, 'iv-1', MAINTENANT);
    expect(prisma.inventaire.updateMany).toHaveBeenCalledWith({ where: { id: 'iv-1', statut: 'OUVERT' }, data: { statut: 'ANNULE', closLe: MAINTENANT, idClosPar: 'u-tit' } });
    expect(prisma.lotStock.updateMany).not.toHaveBeenCalled();
    prisma.inventaire.findMany.mockResolvedValueOnce([feuille([ligne('a', 10, 7, 'x')], 'VALIDE')]);
    const h = await historique(titulaire);
    expect(h[0]).toMatchObject({ ecarts: 1, valeurEcartsGnf: -3000, statut: 'VALIDE' });
  });
});
