import {
  bornes,
  cloturerSession,
  ouvrirSession,
  rapportCaisse,
  sessionCourante,
} from '../src/services/caisse.service';
import type { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

// Le chiffre par equipe a ses propres tests (pharmacie-equipes.test.ts).
jest.mock('../src/services/chiffre-equipes.service', () => ({
  chiffreParEquipe: async () => [],
  etatGardeSession: async () => ({ aCloturer: false, finGarde: '2026-12-05T19:00:00.000Z' }),
}));

// Lot B des parametres : l avis d ecart a ses propres tests (notifications-structure.test.ts).
jest.mock('../src/services/notifications-structure.service', () => ({ prevenirEcartCaisse: jest.fn() }));

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    pharmacienProfile: { findUnique: jest.fn() },
    sessionCaisse: {
      findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(),
      updateMany: jest.fn(), findUniqueOrThrow: jest.fn(),
    },
    venteComptoir: { groupBy: jest.fn() },
    // EF-08-07 : sans remboursement par defaut ; de simples fonctions, que resetAllMocks ne vide pas.
    remboursementVente: { groupBy: async () => [], findMany: async () => [], create: async () => ({}) },
    // PH3 : les especes hors des ventes.
    mouvementCaisse: { groupBy: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findMany: M };
    pharmacienProfile: { findUnique: M };
    sessionCaisse: {
      findFirst: M; findMany: M; create: M; updateMany: M; findUniqueOrThrow: M;
    };
    venteComptoir: { groupBy: M };
    mouvementCaisse: { groupBy: M };
    $transaction: M;
  };
};

const titulaire: JwtPayload = { userId: 'owner-1', role: 'PHARMACIEN', sessionId: 'auth-1' } as JwtPayload;
const session = {
  id: 'caisse-1',
  statut: 'OUVERTE',
  montantOuvertureGnf: 50_000,
  montantEspecesEncaisseGnf: null,
  montantTheoriqueGnf: null,
  montantCompteGnf: null,
  ecartGnf: null,
  motifEcart: null,
  ouverteLe: new Date('2026-10-19T08:00:00Z'),
  clotureeLe: null,
  idStructure: 'pharmacie-1',
  idUtilisateur: 'owner-1',
  utilisateur: { id: 'owner-1', prenom: 'Awa', nom: 'Diallo' },
};

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({
    idStructure: 'pharmacie-1',
    structure: { type: 'PHARMACIE' },
    pharmacienProfile: { roleOfficine: 'TITULAIRE' },
  });
  prisma.pharmacienProfile.findUnique.mockResolvedValue({ roleOfficine: 'TITULAIRE' });
  prisma.venteComptoir.groupBy.mockResolvedValue([]);
  prisma.mouvementCaisse.groupBy.mockResolvedValue([]);
  prisma.sessionCaisse.updateMany.mockResolvedValue({ count: 1 });
});

describe('sessions de caisse', () => {
  it('ouvre une session rattachee au compte et a son officine', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValue(null);
    prisma.sessionCaisse.create.mockResolvedValue(session);

    const result = await ouvrirSession(titulaire, { montantOuvertureGnf: 50_000 });

    expect(prisma.sessionCaisse.create).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        idStructure: 'pharmacie-1',
        idUtilisateur: 'owner-1',
        montantOuvertureGnf: 50_000,
      },
    }));
    expect(result.montantTheoriqueGnf).toBe(50_000);
  });

  it('ne permet pas deux sessions ouvertes pour le meme utilisateur', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValue({ id: 'caisse-1' });

    await expect(ouvrirSession(titulaire, { montantOuvertureGnf: 0 }))
      .rejects.toBeInstanceOf(ConflictError);
    expect(prisma.sessionCaisse.create).not.toHaveBeenCalled();
  });

  it('retourne uniquement la session de caisse du vendeur courant', async () => {
    prisma.sessionCaisse.findMany.mockResolvedValue([session]);

    const result = await sessionCourante(titulaire);

    expect(prisma.sessionCaisse.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ idStructure: 'pharmacie-1', idUtilisateur: 'owner-1' }),
      take: 1,
    }));
    expect(result?.utilisateur.id).toBe('owner-1');
  });

  it('fige le montant attendu et l ecart a la cloture', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValue(session);
    prisma.venteComptoir.groupBy
      .mockResolvedValueOnce([
        { statut: 'PAYEE', modePaiement: 'ESPECES', _sum: { montantPatientGnf: 35_000 }, _count: 1 },
        { statut: 'PAYEE', modePaiement: 'ORANGE_MONEY', _sum: { montantPatientGnf: 20_000 }, _count: 1 },
        { statut: 'EN_ATTENTE', modePaiement: 'MTN_MOMO', _sum: { montantPatientGnf: 0 }, _count: 1 },
        { statut: 'ANNULEE', modePaiement: 'ESPECES', _sum: { montantPatientGnf: 50 }, _count: 1 },
      ])
      .mockResolvedValueOnce([]);
    prisma.sessionCaisse.findUniqueOrThrow.mockResolvedValue({
      ...session,
      statut: 'CLOTUREE',
      montantEspecesEncaisseGnf: 35_000,
      montantOrangeMoneyGnf: 20_000,
      montantMtnMomoGnf: 0,
      montantTheoriqueGnf: 85_000,
      montantCompteGnf: 84_000,
      ecartGnf: -1_000,
      motifEcart: 'Ecart compte',
      nombreVentesPayees: 2,
      nombreVentesEnAttente: 1,
      nombreVentesAnnulees: 1,
      clotureeLe: new Date('2026-10-19T18:00:00Z'),
    });

    const result = await cloturerSession(titulaire, 'caisse-1', {
      montantCompteGnf: 84_000,
      motifEcart: 'Ecart compte',
    });

    expect(prisma.sessionCaisse.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: 'caisse-1', statut: 'OUVERTE' },
      data: expect.objectContaining({
        statut: 'CLOTUREE',
        montantEspecesEncaisseGnf: 35_000,
        montantOrangeMoneyGnf: 20_000,
        nombreVentesPayees: 2,
        nombreVentesEnAttente: 1,
        nombreVentesAnnulees: 1,
        montantTheoriqueGnf: 85_000,
        montantCompteGnf: 84_000,
        ecartGnf: -1_000,
      }),
    }));
    expect(result.ecartGnf).toBe(-1_000);
    const { prevenirEcartCaisse } = jest.requireMock('../src/services/notifications-structure.service') as { prevenirEcartCaisse: jest.Mock };
    expect(prevenirEcartCaisse).toHaveBeenCalledWith('pharmacie-1', {
      ecartGnf: -1_000, idCaissier: 'owner-1', clotureeLe: new Date('2026-10-19T18:00:00Z'), chemin: '/pharmacien/caisse',
    });
  });

  it('exige une justification et ne cloture pas en presence d un ecart non motive', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValue(session);
    prisma.venteComptoir.groupBy.mockResolvedValue([{
      statut: 'PAYEE', modePaiement: 'ESPECES',
      _sum: { montantPatientGnf: 100 }, _count: 1,
    }]);

    await expect(cloturerSession(titulaire, 'caisse-1', { montantCompteGnf: 200 }))
      .rejects.toBeInstanceOf(ValidationError);
    expect(prisma.sessionCaisse.updateMany).toHaveBeenCalledTimes(1);
  });

  it('refuse la cloture d une session appartenant a un autre compte', async () => {
    prisma.pharmacienProfile.findUnique.mockResolvedValue({ roleOfficine: 'CAISSIER' });
    prisma.sessionCaisse.findFirst.mockResolvedValue(null);

    await expect(cloturerSession(titulaire, 'autre-caisse', { montantCompteGnf: 0 }))
      .rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('rapport financier de caisse', () => {
  it('filtre les ventes et sessions d un operateur sur son compte', async () => {
    prisma.sessionCaisse.findMany.mockResolvedValue([]);
    prisma.venteComptoir.groupBy.mockResolvedValue([]);
    prisma.pharmacienProfile.findUnique.mockResolvedValue({ roleOfficine: 'CAISSIER' });

    const vue = await rapportCaisse(titulaire, 'MOIS', '2026-10-15');

    // L'ecran le dit : ce n'est pas le chiffre de toute l'officine.
    expect(vue.seulementMesVentes).toBe(true);
    expect(prisma.venteComptoir.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ idStructure: 'pharmacie-1', idVendeur: 'owner-1' }),
    }));
    expect(prisma.sessionCaisse.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ idStructure: 'pharmacie-1', idUtilisateur: 'owner-1' }),
    }));
  });
});

// 2026-12-15 : la semaine et le semestre s'ajoutent au jour, au mois et a l'annee.
describe('les periodes du rapport', () => {
  const de = (a: number, m: number, j: number) => new Date(a, m, j);
  it('jour, semaine du lundi, mois, semestre, annee', () => {
    // Le jeudi 3 decembre 2026.
    expect(bornes('JOUR', '2026-12-03')).toEqual({ debut: de(2026, 11, 3), fin: de(2026, 11, 4) });
    expect(bornes('SEMAINE', '2026-12-03')).toEqual({ debut: de(2026, 10, 30), fin: de(2026, 11, 7) });
    expect(bornes('SEMAINE', '2026-12-06').debut).toEqual(de(2026, 10, 30)); // un dimanche
    expect(bornes('SEMAINE', '2026-11-30').debut).toEqual(de(2026, 10, 30)); // le lundi lui-meme
    expect(bornes('MOIS', '2026-12-03')).toEqual({ debut: de(2026, 11, 1), fin: de(2027, 0, 1) });
    expect(bornes('SEMESTRE', '2026-03-15')).toEqual({ debut: de(2026, 0, 1), fin: de(2026, 6, 1) });
    expect(bornes('SEMESTRE', '2026-12-03')).toEqual({ debut: de(2026, 6, 1), fin: de(2027, 0, 1) });
    expect(bornes('ANNEE', '2026-12-03')).toEqual({ debut: de(2026, 0, 1), fin: de(2027, 0, 1) });
  });
  it('une date invalide est refusee', () => {
    expect(() => bornes('SEMAINE', 'pas-une-date')).toThrow(ValidationError);
  });
});

describe('PH3 : comptage a l aveugle et mouvements', () => {
  it('le caissier ne voit pas ce que sa caisse ouverte doit contenir', async () => {
    prisma.pharmacienProfile.findUnique.mockResolvedValue({ roleOfficine: 'CAISSIER' });
    prisma.sessionCaisse.findMany.mockResolvedValue([session]);
    const result = await sessionCourante(titulaire);
    expect(result?.montantTheoriqueGnf).toBeNull();
    expect(result?.montantEspecesEncaisseGnf).toBeNull();
    expect(result?.comptageAveugle).toBe(true);
  });

  it('le titulaire voit l attendu, mouvements valides compris', async () => {
    prisma.sessionCaisse.findMany.mockResolvedValue([session]);
    prisma.mouvementCaisse.groupBy.mockResolvedValue([
      { idSession: 'caisse-1', sens: 'ENTREE', statut: 'VALIDE', _sum: { montantGnf: 10_000 }, _count: 1 },
      { idSession: 'caisse-1', sens: 'SORTIE', statut: 'VALIDE', _sum: { montantGnf: 5_000 }, _count: 1 },
      { idSession: 'caisse-1', sens: 'SORTIE', statut: 'EN_ATTENTE', _sum: { montantGnf: 7_000 }, _count: 1 },
    ]);
    const result = await sessionCourante(titulaire);
    expect(result?.montantTheoriqueGnf).toBe(55_000);
    expect(result?.comptageAveugle).toBe(false);
    expect(result?.sortiesEnAttente).toBe(1);
  });

  it('une sortie en attente bloque la cloture', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValue(session);
    prisma.mouvementCaisse.groupBy.mockResolvedValue([
      { idSession: 'caisse-1', sens: 'SORTIE', statut: 'EN_ATTENTE', _sum: { montantGnf: 7_000 }, _count: 1 },
    ]);
    await expect(cloturerSession(titulaire, 'caisse-1', { montantCompteGnf: 50_000 }))
      .rejects.toBeInstanceOf(ConflictError);
  });

  it('les sorties validees baissent l attendu fige a la cloture', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValue(session);
    prisma.mouvementCaisse.groupBy.mockResolvedValue([
      { idSession: 'caisse-1', sens: 'SORTIE', statut: 'VALIDE', _sum: { montantGnf: 20_000 }, _count: 1 },
    ]);
    prisma.sessionCaisse.findUniqueOrThrow.mockResolvedValue({ ...session, statut: 'CLOTUREE', montantTheoriqueGnf: 30_000, montantCompteGnf: 30_000, ecartGnf: 0 });
    await cloturerSession(titulaire, 'caisse-1', { montantCompteGnf: 30_000 });
    expect(prisma.sessionCaisse.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ montantTheoriqueGnf: 30_000, ecartGnf: 0 }),
    }));
  });
});
