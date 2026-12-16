// Les cliniques, lot 9a : le stock de la clinique (2026-12-04).
//
// Ce que ce fichier tient :
//   - l'administrateur ou un metier delegue, dans un etablissement de soins ;
//     jamais une pharmacie par ce chemin ;
//   - une reception cree la fiche au besoin, un lot, et un mouvement ENTREE ;
//     un lot deja perime n'entre pas ;
//   - les alertes : rupture, sous le seuil, perime ou perime sous 30 jours ;
//   - le prix de vente de la clinique, ou vide pour le prix national.
jest.mock('../src/config/prisma', () => {
  const tx = {
    stock: { upsert: jest.fn(async () => ({ id: 'sk-1' })) },
    lotStock: { create: jest.fn(async () => ({ id: 'lt-1' })) },
  };
  const prisma = {
    stock: { findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    medicament: { findFirst: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn(async (f: (t: typeof tx) => unknown) => f(tx)),
    __tx: tx,
  };
  return { prisma };
});
jest.mock('../src/services/gestion-deleguee', () => ({ structureGeree: jest.fn(async () => ({ idStructure: 'cl-1', type: 'CLINIQUE', delegue: false })) }));
jest.mock('../src/services/mouvement-stock.service', () => ({ enregistrerMouvementStock: jest.fn() }));

import { ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';
import { chercherCatalogue, lister, recevoir, regler, vueFiche } from '../src/services/stock-clinique.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { __tx: Record<string, Record<string, M>> } };
const { structureGeree } = jest.requireMock('../src/services/gestion-deleguee') as { structureGeree: M };
const { enregistrerMouvementStock } = jest.requireMock('../src/services/mouvement-stock.service') as { enregistrerMouvementStock: M };

const qui = (role = 'ADMIN_STRUCTURE') => ({ userId: 'u-adm', role, sessionId: 's' }) as never;
const d = (iso: string) => new Date(iso);
const MAINTENANT = d('2026-12-04T10:00:00Z');

const FICHE = (p: Record<string, unknown> = {}) => ({
  id: 'sk-1', idMedicament: 'm-1', unite: 'ampoule', quantite: 40, seuilAlerte: 10, prixVenteGnf: null,
  medicament: { libelle: 'Ceftriaxone', nomCommercial: null, dci: 'ceftriaxone', dosage: '1 g', forme: 'poudre injectable', prixUnitaireGnf: 12000 },
  lots: [{ id: 'lt-1', numeroLot: 'A12', quantite: 40, datePeremption: d('2027-06-30T00:00:00Z'), prixAchatGnf: 8000 }],
  ...p,
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.stock.findFirst.mockResolvedValue(FICHE());
});

describe('qui gere le stock', () => {
  it('pas une pharmacie par ce chemin', async () => {
    structureGeree.mockResolvedValueOnce({ idStructure: 'ph-1', type: 'PHARMACIE', delegue: false });
    await expect(lister(qui())).rejects.toBeInstanceOf(ForbiddenError);
    expect(structureGeree).toHaveBeenCalledWith('u-adm', 'GESTION_STOCK');
  });

  it('un centre de sante a son stock : il hospitalise (2026-12-16)', async () => {
    structureGeree.mockResolvedValueOnce({ idStructure: 'cs-1', type: 'CENTRE', delegue: false });
    prisma.stock.findMany.mockResolvedValue([]);
    await expect(lister(qui())).resolves.toBeDefined();
  });

  it('ni un poste de sante ni un laboratoire : ils ne gardent personne', async () => {
    for (const type of ['POSTE', 'LABORATOIRE']) {
      structureGeree.mockResolvedValueOnce({ idStructure: 'x-1', type, delegue: false });
      await expect(lister(qui())).rejects.toBeInstanceOf(ForbiddenError);
    }
  });
});

describe('les alertes', () => {
  it('rupture, sous le seuil, peremption', () => {
    expect(vueFiche(FICHE(), MAINTENANT)).toMatchObject({ alerte: null, alertePeremption: null, libelle: 'Ceftriaxone', prixReferenceGnf: 12000 });
    expect(vueFiche(FICHE({ quantite: 0, lots: [] }), MAINTENANT).alerte).toBe('RUPTURE');
    expect(vueFiche(FICHE({ quantite: 10 }), MAINTENANT).alerte).toBe('SOUS_SEUIL');
    const bientot = vueFiche(FICHE({ lots: [{ id: 'l', numeroLot: null, quantite: 5, datePeremption: d('2026-12-20T00:00:00Z'), prixAchatGnf: 0 }] }), MAINTENANT);
    expect(bientot.alertePeremption).toBe('BIENTOT');
    expect(bientot.lots[0]).toMatchObject({ bientot: true, perime: false });
    const perime = vueFiche(FICHE({ lots: [{ id: 'l', numeroLot: null, quantite: 5, datePeremption: d('2026-12-01T00:00:00Z'), prixAchatGnf: 0 }] }), MAINTENANT);
    expect(perime.alertePeremption).toBe('PERIME');
  });

  it('la liste met les alertes en tete', async () => {
    prisma.stock.findMany.mockResolvedValue([FICHE({ id: 'a' }), FICHE({ id: 'b', quantite: 0, lots: [] })]);
    expect((await lister(qui())).map((f) => f.id)).toEqual(['b', 'a']);
  });
});

describe('recevoir', () => {
  beforeEach(() => prisma.medicament.findFirst.mockResolvedValue({ id: 'm-1' }));

  it('cree le lot, monte la fiche, ecrit le mouvement', async () => {
    await recevoir(qui(), { idMedicament: 'm-1', quantite: 20, unite: 'ampoule', numeroLot: ' B7 ', datePeremption: '2027-03-31T00:00:00.000Z', prixAchatGnf: 7500 });
    expect(prisma.__tx.stock.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { idStructure_idMedicament: { idStructure: 'cl-1', idMedicament: 'm-1' } },
      update: { quantite: { increment: 20 } },
    }));
    expect(prisma.__tx.lotStock.create).toHaveBeenCalledWith({ data: expect.objectContaining({ idStock: 'sk-1', numeroLot: 'B7', quantite: 20, quantiteRecue: 20, prixAchatGnf: 7500 }) });
    expect(enregistrerMouvementStock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ type: 'ENTREE', quantite: 20, idStructure: 'cl-1', idLot: 'lt-1', idUtilisateur: 'u-adm' }));
  });

  it('refuse un lot perime, une quantite nulle, un produit inconnu', async () => {
    await expect(recevoir(qui(), { idMedicament: 'm-1', quantite: 5, datePeremption: '2020-01-01T00:00:00.000Z' })).rejects.toBeInstanceOf(ValidationError);
    await expect(recevoir(qui(), { idMedicament: 'm-1', quantite: 0 })).rejects.toBeInstanceOf(ValidationError);
    prisma.medicament.findFirst.mockResolvedValue(null);
    await expect(recevoir(qui(), { idMedicament: 'm-x', quantite: 5 })).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('regler une fiche', () => {
  it('le prix de la clinique, ou le prix national', async () => {
    prisma.stock.updateMany.mockResolvedValue({ count: 1 });
    await regler(qui(), 'sk-1', { prixVenteGnf: 15000, seuilAlerte: 20 });
    expect(prisma.stock.updateMany).toHaveBeenCalledWith({ where: { id: 'sk-1', idStructure: 'cl-1' }, data: { seuilAlerte: 20, prixVenteGnf: 15000 } });
    await regler(qui(), 'sk-1', { prixVenteGnf: null });
    expect(prisma.stock.updateMany).toHaveBeenLastCalledWith({ where: { id: 'sk-1', idStructure: 'cl-1' }, data: { prixVenteGnf: null } });
  });

  it('pas la fiche d une autre structure', async () => {
    prisma.stock.updateMany.mockResolvedValue({ count: 0 });
    await expect(regler(qui(), 'sk-x', { seuilAlerte: 3 })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('le catalogue', () => {
  it('rien sous deux lettres ; sinon les medicaments actifs', async () => {
    expect(await chercherCatalogue(qui(), 'c')).toEqual([]);
    prisma.medicament.findMany.mockResolvedValue([{ id: 'm-1', libelle: 'Ceftriaxone', nomCommercial: null, dci: 'ceftriaxone', dosage: '1 g', forme: 'poudre', prixUnitaireGnf: 12000 }]);
    expect(await chercherCatalogue(qui(), 'cef')).toEqual([{ id: 'm-1', libelle: 'Ceftriaxone', dosage: '1 g', forme: 'poudre', prixReferenceGnf: 12000 }]);
  });
});
