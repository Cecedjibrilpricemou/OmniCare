// Le rapprochement quotidien des paiements avec la passerelle (EF-08-08,
// 2026-11-29).
//
// Ce que ce fichier tient :
//   - les cinq constats, et leur ordre de gravite ;
//   - un paiement abouti chez l'operateur et en attente chez nous est rattrape
//     par le chemin ordinaire, et garde pour trace sans etre « a traiter » ;
//   - une operation illisible devient un ecart, sans arreter le reste ;
//   - un jour termine ne se refait pas, sauf a la demande ; un ecart par
//     operation et par jour ;
//   - le super administrateur est prevenu quand il y a quelque chose a traiter ;
//   - sans passerelle configuree, rien ne se fait.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    rapprochementJour: { findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn(), findMany: jest.fn() },
    facture: { findMany: jest.fn() },
    venteComptoir: { findMany: jest.fn() },
    ecartPaiement: { upsert: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    utilisateur: { findMany: jest.fn() },
    structureSante: { findMany: jest.fn() },
  },
}));
// `relireOperation` aiguille entre E-Commerce et paiement direct ; ici, elle
// passe par la meme simulation que `lireOperation`.
jest.mock('../src/services/chapchap.service', () => {
  const lireOperation = jest.fn();
  return {
    chapchapEstConfigure: jest.fn(() => true),
    configurationChapChap: jest.fn(() => ({ fraisPortesPar: 'deduct' })),
    lireOperation,
    relireOperation: (id: string) => lireOperation(id),
    estPaye: (s: string | undefined) => s === 'success',
    PREFIXE_DEMO: 'demo:',
  };
});
jest.mock('../src/services/paiement.service', () => ({ appliquerStatutPasserelle: jest.fn() }));
jest.mock('../src/services/vente.service', () => ({ appliquerPaiementVente: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));

import { comparer, debutDuJour, rapprocherJour, rapprocherJoursManquants, relancerJour, traiterEcart } from '../src/services/rapprochement.service';
import { NotFoundError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    rapprochementJour: { findUnique: M; upsert: M; update: M; findMany: M };
    facture: { findMany: M };
    venteComptoir: { findMany: M };
    ecartPaiement: { upsert: M; findMany: M; updateMany: M };
    utilisateur: { findMany: M };
  };
};
const chapchap = jest.requireMock('../src/services/chapchap.service') as { chapchapEstConfigure: M; lireOperation: M };
const { appliquerStatutPasserelle } = jest.requireMock('../src/services/paiement.service') as { appliquerStatutPasserelle: M };
const { appliquerPaiementVente } = jest.requireMock('../src/services/vente.service') as { appliquerPaiementVente: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

const JOUR = new Date('2026-11-28T00:00:00.000Z');

beforeEach(() => {
  jest.clearAllMocks();
  chapchap.chapchapEstConfigure.mockReturnValue(true);
  prisma.rapprochementJour.findUnique.mockResolvedValue(null);
  prisma.rapprochementJour.upsert.mockResolvedValue({});
  prisma.rapprochementJour.update.mockImplementation(({ data }) => Promise.resolve({ jour: JOUR, commenceLe: JOUR, ...data }));
  prisma.facture.findMany.mockResolvedValue([]);
  prisma.venteComptoir.findMany.mockResolvedValue([]);
  prisma.ecartPaiement.upsert.mockResolvedValue({});
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'super-1' }]);
});

describe('comparer : les constats', () => {
  const p = (paye: boolean, annule = false, montantGnf = 25000) => ({ paye, annule, statut: paye ? 'PAYEE' : annule ? 'ANNULEE' : 'EN_ATTENTE', montantGnf });

  it('tout concorde : rien', () => {
    expect(comparer(p(true), { statut: 'success', montantGnf: 25000 }, true)).toBeNull();
    expect(comparer(p(false), { statut: 'failed', montantGnf: 25000 }, true)).toBeNull();
  });

  it('paye chez nous, pas chez l operateur', () => {
    expect(comparer(p(true), { statut: 'pending', montantGnf: 25000 }, true)?.type).toBe('PAYE_SANS_OPERATEUR');
  });

  it('encaisse sur une vente annulee : de l argent a rendre', () => {
    expect(comparer(p(false, true), { statut: 'success', montantGnf: 25000 }, true)?.type).toBe('ENCAISSE_ANNULE');
  });

  it('un autre montant, seulement quand la commission est retenue sur la structure', () => {
    expect(comparer(p(true), { statut: 'success', montantGnf: 24000 }, true)?.type).toBe('MONTANT_DIFFERENT');
    expect(comparer(p(true), { statut: 'success', montantGnf: 25800 }, false)).toBeNull();
  });

  it('abouti chez l operateur, en attente chez nous : rattrapable', () => {
    const c = comparer(p(false), { statut: 'success', montantGnf: 25000 }, true);
    expect(c).toMatchObject({ type: 'ENCAISSE_NON_ENREGISTRE', corrigeAuto: true });
  });
});

describe('rapprocher un jour', () => {
  it('relit les operations de la veille, factures et ventes', async () => {
    await rapprocherJour(new Date('2026-11-28T15:30:00Z'));
    const ou = prisma.facture.findMany.mock.calls[0][0].where;
    expect(ou.idOperation).toEqual({ not: null });
    expect(ou.creeLe).toEqual({ gte: JOUR, lt: new Date('2026-11-29T00:00:00.000Z') });
    expect(prisma.venteComptoir.findMany.mock.calls[0][0].where.creeLe).toEqual(ou.creeLe);
  });

  // Mode demo (2026-12-30) : rien n'a ete encaisse, il n'y a rien a rapprocher.
  it('laisse de cote les paiements demo, factures et ventes', async () => {
    await rapprocherJour(new Date('2026-11-28T15:30:00Z'));
    expect(prisma.facture.findMany.mock.calls[0][0].where.NOT).toEqual({ idOperation: { startsWith: 'demo:' } });
    expect(prisma.venteComptoir.findMany.mock.calls[0][0].where.NOT).toEqual({ idOperation: { startsWith: 'demo:' } });
  });

  it('rattrape un paiement non enregistre, par le chemin ordinaire, sans le mettre « a traiter »', async () => {
    prisma.facture.findMany.mockResolvedValue([{ id: 'f-1', idOperation: 'op-1', statut: 'EN_ATTENTE', montantGnf: 25000, commande: null }]);
    prisma.venteComptoir.findMany.mockResolvedValue([{ id: 'v-1', idOperation: 'op-2', statut: 'EN_ATTENTE', montantPatientGnf: 8000, idStructure: 'ph-1' }]);
    chapchap.lireOperation.mockResolvedValue({ statut: 'success', montantGnf: 25000, referenceTransaction: 'OM-1', moyenPaiement: 'orange_money' });
    chapchap.lireOperation.mockResolvedValueOnce({ statut: 'success', montantGnf: 25000, referenceTransaction: 'OM-1', moyenPaiement: 'orange_money' });
    chapchap.lireOperation.mockResolvedValueOnce({ statut: 'success', montantGnf: 8000, referenceTransaction: 'OM-2' });

    const r = await rapprocherJour(JOUR);
    expect(appliquerStatutPasserelle).toHaveBeenCalledWith('f-1', 'success', { referenceTransaction: 'OM-1', moyenPaiement: 'orange_money' });
    expect(appliquerPaiementVente).toHaveBeenCalledWith('v-1', 'success', { referenceTransaction: 'OM-2' });
    expect(r).toMatchObject({ lues: 2, ecarts: 0, corriges: 2 });
    // Rien a traiter : personne n'est derange.
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('un ecart grave est garde, une operation illisible aussi, et le super admin est prevenu', async () => {
    prisma.facture.findMany.mockResolvedValue([
      { id: 'f-1', idOperation: 'op-1', statut: 'PAYEE', montantGnf: 25000, commande: { idPharmacie: 'ph-1' } },
      { id: 'f-2', idOperation: 'op-2', statut: 'EN_ATTENTE', montantGnf: 9000, commande: null },
    ]);
    chapchap.lireOperation
      .mockResolvedValueOnce({ statut: 'failed', montantGnf: 25000 })
      .mockRejectedValueOnce(new Error('passerelle injoignable'));

    const r = await rapprocherJour(JOUR);
    const types = prisma.ecartPaiement.upsert.mock.calls.map((c) => c[0].create.type);
    expect(types).toEqual(['PAYE_SANS_OPERATEUR', 'ILLISIBLE']);
    expect(prisma.ecartPaiement.upsert.mock.calls[0][0].create).toMatchObject({ idFacture: 'f-1', idStructure: 'ph-1', jour: JOUR });
    // Un ecart par operation et par jour : le relancer met a jour, ne double pas.
    expect(prisma.ecartPaiement.upsert.mock.calls[0][0].where).toEqual({ jour_idOperation: { jour: JOUR, idOperation: 'op-1' } });
    expect(r).toMatchObject({ lues: 1, ecarts: 2, corriges: 0 });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'super-1', type: 'ECART_PAIEMENT' }));
  });

  it('un jour termine ne se refait pas, sauf a la demande', async () => {
    prisma.rapprochementJour.findUnique.mockResolvedValue({ termineLe: new Date() });
    expect(await rapprocherJour(JOUR)).toBeNull();
    expect(prisma.facture.findMany).not.toHaveBeenCalled();
    await rapprocherJour(JOUR, true);
    expect(prisma.facture.findMany).toHaveBeenCalled();
  });

  it('sans passerelle configuree, rien', async () => {
    chapchap.chapchapEstConfigure.mockReturnValue(false);
    expect(await rapprocherJour(JOUR)).toBeNull();
    expect(prisma.rapprochementJour.upsert).not.toHaveBeenCalled();
  });

  it('le job : la veille et l avant-veille', async () => {
    await rapprocherJoursManquants(new Date('2026-11-29T03:00:00Z'));
    const jours = prisma.rapprochementJour.findUnique.mock.calls.map((c) => c[0].where.jour.toISOString().slice(0, 10));
    expect(jours).toEqual(['2026-11-28', '2026-11-27']);
  });
});

describe('l administration', () => {
  const superAdmin = { userId: 'super-1', role: 'SUPER_ADMIN', sessionId: 's' } as JwtPayload;

  it('traiter un ecart demande une note, et ne se fait qu une fois', async () => {
    await expect(traiterEcart(superAdmin, 'e-1', 'ok')).rejects.toBeInstanceOf(ValidationError);
    prisma.ecartPaiement.updateMany.mockResolvedValue({ count: 1 });
    await traiterEcart(superAdmin, 'e-1', '  Remboursé   au comptoir  ');
    expect(prisma.ecartPaiement.updateMany.mock.calls[0][0]).toEqual({
      where: { id: 'e-1', traiteLe: null },
      data: { traiteLe: expect.any(Date), noteTraitement: 'Remboursé au comptoir', idTraitePar: 'super-1' },
    });
    prisma.ecartPaiement.updateMany.mockResolvedValue({ count: 0 });
    await expect(traiterEcart(superAdmin, 'e-1', 'Remboursé au comptoir')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('relancer : un jour termine seulement, et une date valable', async () => {
    await expect(relancerJour('pas-une-date')).rejects.toBeInstanceOf(ValidationError);
    await expect(relancerJour(debutDuJour(new Date()).toISOString().slice(0, 10))).rejects.toBeInstanceOf(ValidationError);
    prisma.rapprochementJour.findUnique.mockResolvedValue({ termineLe: new Date() });
    await relancerJour('2026-11-20');
    expect(prisma.facture.findMany).toHaveBeenCalled();
  });
});
