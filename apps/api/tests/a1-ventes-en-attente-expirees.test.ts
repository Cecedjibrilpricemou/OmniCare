// A1 (2026-12-13) : une vente mobile non payee rend ses boites.
//
// Les lots sortent du stock des la creation d'une vente mobile. Un client qui
// ne payait jamais laissait la vente en attente pour toujours, et ses boites
// hors du stock. Ces tests tiennent la tache qui, passe 30 minutes, relit le
// paiement chez l'operateur puis regle la vente ou rend ses boites.
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  DELAI_MAX_VENTE_ILLISIBLE_MINUTES,
  DELAI_VENTE_EN_ATTENTE_MINUTES,
  MOTIF_VENTE_EXPIREE,
  appliquerPaiementVente,
  expirerVentesEnAttente,
} from '../src/services/vente.service';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    venteComptoir: {
      findMany: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(),
      update: jest.fn(), updateMany: jest.fn(),
    },
    lotStock: { update: jest.fn() },
    stock: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../src/services/mouvement-stock.service', () => ({ enregistrerMouvementStock: jest.fn() }));
jest.mock('../src/services/chapchap.service', () => ({
  ...jest.requireActual('../src/services/chapchap.service'),
  relireOperation: jest.fn(),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    venteComptoir: { findMany: M; findUnique: M; findUniqueOrThrow: M; update: M; updateMany: M };
    lotStock: { update: M };
    stock: { updateMany: M };
    $transaction: M;
  };
};
const { relireOperation } = jest.requireMock('../src/services/chapchap.service') as { relireOperation: M };
const { enregistrerMouvementStock } = jest.requireMock('../src/services/mouvement-stock.service') as { enregistrerMouvementStock: M };
const { logger } = jest.requireMock('../src/config/logger') as { logger: { error: M } };

const MAINTENANT = new Date('2026-12-13T12:00:00Z');
const ilYA = (minutes: number) => new Date(MAINTENANT.getTime() - minutes * 60_000);

const vente = (id: string, minutes: number) => ({ id, idOperation: `op-${id}`, idVendeur: 'vendeur-1', creeLe: ilYA(minutes) });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  prisma.venteComptoir.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
    Promise.resolve({ id: where.id, statut: 'EN_ATTENTE', statutOperateur: 'new', idOperation: `op-${where.id}` }));
  prisma.venteComptoir.findUniqueOrThrow.mockResolvedValue({
    idStructure: 'officine-1',
    lignes: [{ quantite: 2, idMedicament: 'med-1', lotsConsommes: [{ idLot: 'lot-1', quantite: 2 }] }],
  });
  prisma.venteComptoir.updateMany.mockResolvedValue({ count: 1 });
  prisma.lotStock.update.mockResolvedValue({ idStock: 'stock-1' });
  prisma.stock.updateMany.mockResolvedValue({ count: 1 });
});

/** Les appels qui annulent (et non ceux qui reglent). */
const annulations = () => prisma.venteComptoir.updateMany.mock.calls
  .map((c) => c[0])
  .filter((a: { data: { statut: string } }) => a.data.statut === 'ANNULEE');

describe('les delais', () => {
  it('30 minutes pour payer, 2 heures au plus si l operateur ne repond pas', () => {
    expect(DELAI_VENTE_EN_ATTENTE_MINUTES).toBe(30);
    expect(DELAI_MAX_VENTE_ILLISIBLE_MINUTES).toBe(120);
    expect(MOTIF_VENTE_EXPIREE).toContain('30 minutes');
  });

  it('ne cherche que les ventes en attente, avec une operation, de plus de 30 minutes', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([]);
    await expirerVentesEnAttente(MAINTENANT);
    const requete = prisma.venteComptoir.findMany.mock.calls[0]![0];
    expect(requete.where).toEqual({ statut: 'EN_ATTENTE', idOperation: { not: null }, creeLe: { lt: ilYA(30) } });
    expect(requete.orderBy).toEqual({ creeLe: 'asc' });
    expect(requete.take).toBe(50);
  });
});

describe('expirerVentesEnAttente', () => {
  it('paye chez l operateur : la vente est reglee, pas annulee', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([vente('v1', 45)]);
    relireOperation.mockResolvedValue({ statut: 'success', referenceTransaction: 'TXN-1' });

    const r = await expirerVentesEnAttente(MAINTENANT);

    expect(r).toEqual({ payees: 1, annulees: 0, reportees: 0 });
    expect(prisma.venteComptoir.updateMany.mock.calls[0]![0].data).toMatchObject({ statut: 'PAYEE', referenceTransaction: 'TXN-1' });
    expect(annulations()).toHaveLength(0);
    expect(prisma.lotStock.update).not.toHaveBeenCalled();
  });

  it.each(['pending', 'new', 'error', 'failed', 'expired', undefined])(
    'pas paye (%s) : la vente est annulee et ses boites reviennent', async (statut) => {
      prisma.venteComptoir.findMany.mockResolvedValue([vente('v1', 45)]);
      relireOperation.mockResolvedValue({ statut, referenceTransaction: null });

      const r = await expirerVentesEnAttente(MAINTENANT);

      expect(r).toEqual({ payees: 0, annulees: 1, reportees: 0 });
      const [annulation] = annulations();
      expect(annulation.where).toEqual({ id: 'v1', statut: 'EN_ATTENTE' });
      expect(annulation.data).toMatchObject({ statut: 'ANNULEE', motifAnnulation: MOTIF_VENTE_EXPIREE, idAnnuleePar: null });
      expect(prisma.lotStock.update).toHaveBeenCalledWith({ where: { id: 'lot-1' }, data: { quantite: { increment: 2 } } });
      expect(prisma.stock.updateMany.mock.calls[0]![0].data).toEqual({ quantite: { increment: 2 } });
      expect(enregistrerMouvementStock.mock.calls[0]![1]).toMatchObject({ quantite: 2, idUtilisateur: 'vendeur-1', idLot: 'lot-1' });
    });

  it('operateur injoignable, vente de moins de 2 heures : on reessaiera', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([vente('v1', 60)]);
    relireOperation.mockRejectedValue(new Error('injoignable'));

    const r = await expirerVentesEnAttente(MAINTENANT);

    expect(r).toEqual({ payees: 0, annulees: 0, reportees: 1 });
    expect(prisma.venteComptoir.updateMany).not.toHaveBeenCalled();
  });

  it('operateur injoignable, vente de plus de 2 heures : les boites reviennent quand meme', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([vente('v1', 125)]);
    relireOperation.mockRejectedValue(new Error('injoignable'));

    const r = await expirerVentesEnAttente(MAINTENANT);

    expect(r).toEqual({ payees: 0, annulees: 1, reportees: 0 });
    expect(annulations()).toHaveLength(1);
  });

  it('payee entre la relecture et l annulation : elle reste payee, sans erreur', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([vente('v1', 45)]);
    relireOperation.mockResolvedValue({ statut: 'pending' });
    prisma.venteComptoir.updateMany.mockResolvedValue({ count: 0 });

    const r = await expirerVentesEnAttente(MAINTENANT);

    expect(r).toEqual({ payees: 0, annulees: 0, reportees: 0 });
    expect(prisma.lotStock.update).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('une vente en erreur n empeche pas de traiter les suivantes', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([vente('v1', 50), vente('v2', 40)]);
    relireOperation.mockResolvedValue({ statut: 'pending' });
    prisma.venteComptoir.findUniqueOrThrow
      .mockRejectedValueOnce(new Error('base occupee'))
      .mockResolvedValue({ idStructure: 'officine-1', lignes: [] });

    const r = await expirerVentesEnAttente(MAINTENANT);

    expect(r.annulees).toBe(1);
    expect(annulations()[0].where.id).toBe('v2');
    expect(logger.error).toHaveBeenCalledWith('[VENTE] expiration impossible', expect.objectContaining({ idVente: 'v1' }));
  });
});

describe('un paiement qui arrive apres l annulation', () => {
  it('ne ressuscite pas la vente, et le journal dit qu il faut rendre l argent', async () => {
    prisma.venteComptoir.findUnique.mockResolvedValue({ id: 'v1', statut: 'ANNULEE', statutOperateur: 'pending', idOperation: 'op-v1' });

    const r = await appliquerPaiementVente('v1', 'success', { referenceTransaction: 'TXN-9' });

    expect(r).toEqual({ changee: false, dejaPayee: false });
    expect(prisma.venteComptoir.updateMany).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith('[VENTE] paiement recu sur une vente annulee : a rendre', { idVente: 'v1' });
  });

  it('un echec tardif sur une vente annulee ne dit rien', async () => {
    prisma.venteComptoir.findUnique.mockResolvedValue({ id: 'v1', statut: 'ANNULEE', statutOperateur: 'pending', idOperation: 'op-v1' });
    await appliquerPaiementVente('v1', 'error');
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('la tache de fond', () => {
  it('passe toutes les 5 minutes, sous verrou', () => {
    const jobs = readFileSync(join(__dirname, '..', 'src', 'services', 'job.service.ts'), 'utf8');
    expect(jobs).toMatch(/withOptionalRedisLock\('ventes-en-attente', async \(\) => \{\s+const r = await expirerVentesEnAttente\(\);/);
    expect(jobs).toContain('setInterval(runVentesEnAttente, 5 * 60 * 1000).unref();');
  });
});
