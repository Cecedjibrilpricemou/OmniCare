// Les cliniques, lot 9b : le stock au lit du patient (2026-12-04).
//
// Ce que ce fichier tient :
//   - une prise « faite » sort du stock (lots non perimes) et ajoute une ligne
//     a la facture, au prix de la clinique ou au prix national ;
//   - sans stock suffisant, rien ne sort mais la prise est facturee et reste
//     « a regulariser » ; une facture close ne bloque pas le soin ;
//   - une ligne annulee remet en stock ce qui etait sorti ;
//   - la regularisation sort le stock une fois revenu, sinon elle refuse.
jest.mock('../src/config/prisma', () => {
  const tx = {
    stock: { findUnique: jest.fn(), updateMany: jest.fn(async () => ({ count: 1 })), update: jest.fn(), findMany: jest.fn() },
    lotStock: { aggregate: jest.fn(), update: jest.fn() },
    medicament: { findUnique: jest.fn(async () => ({ prixUnitaireGnf: 1000 })) },
    ligneFactureVisite: { create: jest.fn(async () => ({ id: 'lf-1' })) },
    consommationSoin: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    mouvementStock: { findMany: jest.fn() },
    regularisationSoin: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  tx.$transaction.mockImplementation(async (f: (t: unknown) => unknown) => f(tx));
  return { prisma: tx };
});
jest.mock('../src/services/approvisionnement.service', () => ({ consommerLots: jest.fn(async () => [{ idLot: 'lt-1', quantite: 2 }]) }));
jest.mock('../src/services/facture-visite.service', () => ({ factureDe: jest.fn(async () => 'fv-1'), recalculer: jest.fn() }));
jest.mock('../src/services/mouvement-stock.service', () => ({ enregistrerMouvementStock: jest.fn() }));
jest.mock('../src/services/gestion-deleguee', () => ({ structureGeree: jest.fn(async () => ({ idStructure: 'st-1', type: 'CLINIQUE', delegue: false })) }));

import { ConflictError, ForbiddenError, NotFoundError } from '../src/utils/app-error';
import { aRegulariser, consommerALaPrise, regulariser, retourAuStock, sortirDuStock } from '../src/services/stock-soins.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };
const { factureDe, recalculer } = jest.requireMock('../src/services/facture-visite.service') as Record<string, M>;
const { enregistrerMouvementStock } = jest.requireMock('../src/services/mouvement-stock.service') as Record<string, M>;
const { consommerLots } = jest.requireMock('../src/services/approvisionnement.service') as Record<string, M>;
const { structureGeree } = jest.requireMock('../src/services/gestion-deleguee') as { structureGeree: M };

const tx = prisma as never;
const MAINTENANT = new Date('2026-12-06T08:05:00Z');
const PRISE = {
  idAdministration: 'ad-1', ligne: { libelle: 'Ceftriaxone 1 g', idMedicament: 'm-1', quantiteParPrise: 2 },
  sejour: { idEpisode: 'ep-1', idStructure: 'st-1', idPatient: 'p-1' }, idUtilisateur: 'u-inf', maintenant: MAINTENANT,
};
const qui = () => ({ userId: 'u-adm', role: 'ADMIN_STRUCTURE', sessionId: 's' }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  prisma.stock.findUnique.mockResolvedValue({ id: 'sk-1', quantite: 40, prixVenteGnf: 15000 });
  prisma.lotStock.aggregate.mockResolvedValue({ _sum: { quantite: 40 } });
  prisma.stock.updateMany.mockResolvedValue({ count: 1 });
  factureDe.mockResolvedValue('fv-1');
});

describe('la prise faite', () => {
  it('sort du stock, au lot le plus proche de la peremption, et va sur la facture au prix de la clinique', async () => {
    await consommerALaPrise(tx, PRISE);
    expect(consommerLots).toHaveBeenCalledWith(prisma, 'sk-1', 2, MAINTENANT);
    expect(prisma.stock.updateMany).toHaveBeenCalledWith({ where: { id: 'sk-1', quantite: { gte: 2 } }, data: { quantite: { decrement: 2 } } });
    expect(enregistrerMouvementStock).toHaveBeenCalledWith(prisma, expect.objectContaining({ type: 'SORTIE', quantite: -2, reference: 'ad-1', idLot: 'lt-1' }));
    expect(prisma.ligneFactureVisite.create).toHaveBeenCalledWith({ data: {
      idFacture: 'fv-1', source: 'MEDICAMENT', libelle: 'Ceftriaxone 1 g', categorie: 'MEDICAMENT',
      prixUnitaireGnf: 15000, quantite: 2, montantGnf: 30000, idAjoutePar: 'u-inf',
    }, select: { id: true } });
    expect(recalculer).toHaveBeenCalledWith(prisma, 'fv-1');
    expect(prisma.consommationSoin.create).toHaveBeenCalledWith({ data: {
      idAdministration: 'ad-1', idStructure: 'st-1', idMedicament: 'm-1', quantite: 2, sortieFaite: true, idLigneFacture: 'lf-1',
    } });
  });

  it('sans stock : rien ne sort, la prise est facturee au prix national et reste a regulariser', async () => {
    prisma.stock.findUnique.mockResolvedValue(null);
    await consommerALaPrise(tx, PRISE);
    expect(consommerLots).not.toHaveBeenCalled();
    expect(prisma.ligneFactureVisite.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ prixUnitaireGnf: 1000, montantGnf: 2000 }) }));
    expect(prisma.consommationSoin.create).toHaveBeenCalledWith({ data: expect.objectContaining({ sortieFaite: false }) });
  });

  it('les lots perimes ne comptent pas', async () => {
    prisma.lotStock.aggregate.mockResolvedValue({ _sum: { quantite: 1 } });
    expect(await sortirDuStock(tx, { idStructure: 'st-1', idMedicament: 'm-1', quantite: 2, reference: 'x', motif: 'x', idUtilisateur: 'u', maintenant: MAINTENANT })).toBe(false);
    expect(consommerLots).not.toHaveBeenCalled();
  });

  it('une facture close ne bloque pas le soin', async () => {
    factureDe.mockRejectedValue(new ConflictError('close'));
    await consommerALaPrise(tx, PRISE);
    expect(prisma.ligneFactureVisite.create).not.toHaveBeenCalled();
    expect(prisma.consommationSoin.create).toHaveBeenCalledWith({ data: expect.objectContaining({ idLigneFacture: null, sortieFaite: true }) });
  });
});

describe('l annulation sur la facture', () => {
  it('remet en stock ce qui etait sorti, au meme lot', async () => {
    prisma.consommationSoin.findUnique.mockResolvedValue({ idAdministration: 'ad-1', idStructure: 'st-1', idMedicament: 'm-1' });
    prisma.mouvementStock.findMany.mockResolvedValue([{ quantite: -2, idLot: 'lt-1', idStock: 'sk-1' }]);
    await retourAuStock(tx, 'lf-1', 'u-acc');
    expect(prisma.lotStock.update).toHaveBeenCalledWith({ where: { id: 'lt-1' }, data: { quantite: { increment: 2 } } });
    expect(prisma.stock.update).toHaveBeenCalledWith({ where: { id: 'sk-1' }, data: { quantite: { increment: 2 } } });
    expect(enregistrerMouvementStock).toHaveBeenCalledWith(prisma, expect.objectContaining({ type: 'ENTREE', quantite: 2, reference: 'ad-1', idUtilisateur: 'u-acc' }));
  });

  it('rien de sorti, rien a remettre', async () => {
    prisma.consommationSoin.findUnique.mockResolvedValue({ idAdministration: 'ad-1', idStructure: 'st-1', idMedicament: 'm-1' });
    prisma.mouvementStock.findMany.mockResolvedValue([]);
    await retourAuStock(tx, 'lf-1', 'u-acc');
    expect(enregistrerMouvementStock).not.toHaveBeenCalled();
  });
});

describe('a regulariser', () => {
  const C = { id: 'cs-1', idAdministration: 'ad-1', idMedicament: 'm-1', quantite: 2, creeLe: MAINTENANT, administration: { ligne: { libelle: 'Ceftriaxone 1 g', sejour: { numero: 'HO-7' } } } };

  it('un centre de sante regularise ses prises (2026-12-16) ; pas une pharmacie', async () => {
    // Avant, le centre hospitalisait sans pouvoir ouvrir cette liste : ses
    // prises restaient a regulariser pour toujours.
    structureGeree.mockResolvedValueOnce({ idStructure: 'cs-1', type: 'CENTRE', delegue: false });
    prisma.consommationSoin.findMany.mockResolvedValue([]);
    prisma.stock.findMany.mockResolvedValue([]);
    await expect(aRegulariser(qui())).resolves.toEqual([]);
    structureGeree.mockResolvedValueOnce({ idStructure: 'ph-1', type: 'PHARMACIE', delegue: false });
    await expect(aRegulariser(qui())).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('la liste : le numero d hospitalisation, jamais le nom', async () => {
    prisma.consommationSoin.findMany.mockResolvedValue([C]);
    prisma.stock.findMany.mockResolvedValue([{ idMedicament: 'm-1', quantite: 5 }]);
    expect(await aRegulariser(qui())).toEqual([{ id: 'cs-1', libelle: 'Ceftriaxone 1 g', quantite: 2, donneLe: MAINTENANT.toISOString(), hospitalisation: 'HO-7', enStock: 5 }]);
  });

  it('sort le stock une fois revenu ; sinon refuse', async () => {
    prisma.consommationSoin.findFirst.mockResolvedValue(C);
    prisma.consommationSoin.findMany.mockResolvedValue([]);
    await regulariser(qui(), 'cs-1');
    expect(prisma.regularisationSoin.create).toHaveBeenCalledWith({ data: { idConsommation: 'cs-1', idUtilisateur: 'u-adm' } });
    prisma.stock.findUnique.mockResolvedValue({ id: 'sk-1', quantite: 1 });
    await expect(regulariser(qui(), 'cs-1')).rejects.toBeInstanceOf(ConflictError);
    prisma.consommationSoin.findFirst.mockResolvedValue(null);
    await expect(regulariser(qui(), 'cs-x')).rejects.toBeInstanceOf(NotFoundError);
  });
});
