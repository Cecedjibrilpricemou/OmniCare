// PH3 (2026-12-26) : especes hors des ventes, rapport Z, controle du soir.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    sessionCaisse: { findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    mouvementCaisse: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn(), findUniqueOrThrow: jest.fn(), aggregate: jest.fn() },
    venteComptoir: { aggregate: jest.fn(), groupBy: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    remboursementVente: { aggregate: jest.fn(), groupBy: jest.fn() },
    pharmacienProfile: { findMany: jest.fn() },
    structureSante: { findUnique: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/services/vente.service', () => ({ officineDe: jest.fn(async () => 'ph-1'), estTitulaire: jest.fn(async () => false) }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(async () => undefined) }));
jest.mock('../src/services/caisse.service', () => ({
  bornes: jest.requireActual('../src/services/caisse.service').bornes,
  SESSION_INCLUDE: {},
  mouvementsParSession: jest.fn(async () => new Map()),
  versVuesSessions: jest.fn(async (sessions: { id: string }[]) => sessions.map((s) => ({ id: s.id }))),
}));

import { ajouterMouvement, controleSoir, deciderMouvement, rapportZ } from '../src/services/caisse-mouvements.service';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const { estTitulaire } = jest.requireMock('../src/services/vente.service') as { estTitulaire: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

const caissier = { userId: 'u-cai', role: 'PHARMACIEN' } as unknown as JwtPayload;
const personne = { id: 'u-cai', prenom: 'Mariama', nom: 'Sow' };
const session = { id: 's-1', statut: 'OUVERTE', montantOuvertureGnf: 50_000, idUtilisateur: 'u-cai', utilisateur: personne };
const mouvement = (extra: Record<string, unknown> = {}) => ({
  id: 'mv-1', idSession: 's-1', sens: 'SORTIE', nature: 'PETITE_DEPENSE', montantGnf: 10_000, motif: 'Achat de sachets',
  statut: 'EN_ATTENTE', motifRefus: null, creeLe: new Date('2026-12-26T10:00:00Z'), decideLe: null, auteur: personne, decidePar: null, ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  estTitulaire.mockResolvedValue(false);
  prisma.sessionCaisse.findFirst.mockResolvedValue(session);
  prisma.sessionCaisse.updateMany.mockResolvedValue({ count: 1 });
  prisma.venteComptoir.aggregate.mockResolvedValue({ _sum: { montantPatientGnf: 30_000 } });
  prisma.remboursementVente.aggregate.mockResolvedValue({ _sum: { montantGnf: 0 } });
  prisma.mouvementCaisse.aggregate.mockResolvedValue({ _sum: { montantGnf: 0 } });
  prisma.mouvementCaisse.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => mouvement(data));
  prisma.pharmacienProfile.findMany.mockResolvedValue([{ idUtilisateur: 'u-tit' }]);
});

describe('ajouterMouvement', () => {
  it('une sortie du caissier attend l accord du titulaire, qui est prevenu', async () => {
    const vue = await ajouterMouvement(caissier, 's-1', { sens: 'SORTIE', nature: 'PETITE_DEPENSE', montantGnf: 10_000, motif: 'Achat de sachets' });
    expect(vue.statut).toBe('EN_ATTENTE');
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-tit', type: 'SORTIE_CAISSE' }));
  });

  it('une sortie du titulaire est valide tout de suite', async () => {
    estTitulaire.mockResolvedValue(true);
    const vue = await ajouterMouvement(caissier, 's-1', { sens: 'SORTIE', nature: 'VERSEMENT_BANQUE', montantGnf: 10_000, motif: 'Depot a la banque' });
    expect(vue.statut).toBe('VALIDE');
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('une entree de monnaie est valide', async () => {
    const vue = await ajouterMouvement(caissier, 's-1', { sens: 'ENTREE', nature: 'APPORT_MONNAIE', montantGnf: 5_000, motif: 'Monnaie du matin' });
    expect(vue.statut).toBe('VALIDE');
  });

  it('refuse une sortie plus grande que les especes de la caisse', async () => {
    prisma.mouvementCaisse.aggregate.mockResolvedValue({ _sum: { montantGnf: 70_000 } });
    await expect(ajouterMouvement(caissier, 's-1', { sens: 'SORTIE', nature: 'AUTRE', montantGnf: 20_000, motif: 'Autre motif' }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse un motif trop court, et un apport en sortie', async () => {
    await expect(ajouterMouvement(caissier, 's-1', { sens: 'ENTREE', nature: 'APPORT_MONNAIE', montantGnf: 5_000, motif: 'ok' }))
      .rejects.toBeInstanceOf(ValidationError);
    await expect(ajouterMouvement(caissier, 's-1', { sens: 'SORTIE', nature: 'APPORT_MONNAIE', montantGnf: 5_000, motif: 'Monnaie du matin' }))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse sur une caisse cloturee ou d un autre', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValueOnce({ ...session, statut: 'CLOTUREE' });
    await expect(ajouterMouvement(caissier, 's-1', { sens: 'ENTREE', nature: 'APPORT_MONNAIE', montantGnf: 5_000, motif: 'Monnaie du matin' }))
      .rejects.toBeInstanceOf(ConflictError);
    prisma.sessionCaisse.findFirst.mockResolvedValueOnce(null);
    await expect(ajouterMouvement(caissier, 's-2', { sens: 'ENTREE', nature: 'APPORT_MONNAIE', montantGnf: 5_000, motif: 'Monnaie du matin' }))
      .rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('deciderMouvement', () => {
  beforeEach(() => {
    prisma.mouvementCaisse.findFirst.mockResolvedValue({ id: 'mv-1', statut: 'EN_ATTENTE', idAuteur: 'u-cai', montantGnf: 10_000, session: { statut: 'OUVERTE' } });
    prisma.mouvementCaisse.updateMany.mockResolvedValue({ count: 1 });
    prisma.mouvementCaisse.findUniqueOrThrow.mockResolvedValue(mouvement({ statut: 'VALIDE' }));
  });

  it('seul le titulaire decide', async () => {
    await expect(deciderMouvement(caissier, 'mv-1', { accepter: true })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('accepte et previent l auteur', async () => {
    estTitulaire.mockResolvedValue(true);
    const vue = await deciderMouvement(caissier, 'mv-1', { accepter: true });
    expect(vue.statut).toBe('VALIDE');
    expect(prisma.mouvementCaisse.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'mv-1', statut: 'EN_ATTENTE' } }));
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-cai' }));
  });

  it('un refus demande un motif ; deja decidee : conflit', async () => {
    estTitulaire.mockResolvedValue(true);
    await expect(deciderMouvement(caissier, 'mv-1', { accepter: false })).rejects.toBeInstanceOf(ValidationError);
    prisma.mouvementCaisse.findFirst.mockResolvedValueOnce({ id: 'mv-1', statut: 'VALIDE', idAuteur: 'u-cai', montantGnf: 1, session: { statut: 'OUVERTE' } });
    await expect(deciderMouvement(caissier, 'mv-1', { accepter: true })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('rapportZ', () => {
  it('se tire une fois la caisse cloturee', async () => {
    await expect(rapportZ(caissier, 's-1')).rejects.toBeInstanceOf(ConflictError);
  });

  it('additionne le vendu, l encaisse par mode et les ventes annulees', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValue({ ...session, statut: 'CLOTUREE' });
    prisma.structureSante.findUnique.mockResolvedValue({ nom: 'Pharmacie du Port' });
    prisma.venteComptoir.groupBy.mockResolvedValue([
      { modePaiement: 'ESPECES', _sum: { montantNetGnf: 40_000, montantPatientGnf: 30_000, montantAssureGnf: 10_000 }, _count: 3 },
      { modePaiement: 'ORANGE_MONEY', _sum: { montantNetGnf: 20_000, montantPatientGnf: 20_000, montantAssureGnf: 0 }, _count: 1 },
    ]);
    prisma.remboursementVente.groupBy.mockResolvedValue([{ modePaiement: 'ESPECES', _sum: { montantGnf: 2_000 } }]);
    prisma.mouvementCaisse.findMany.mockResolvedValue([mouvement({ statut: 'VALIDE' })]);
    prisma.venteComptoir.findMany.mockResolvedValue([
      { id: 'v-9', numero: 'VE-9', montantNetGnf: 5_000, motifAnnulation: 'Erreur de produit', annuleeLe: new Date('2026-12-26T11:00:00Z'), annuleePar: { prenom: 'A', nom: 'B' } },
    ]);
    const z = await rapportZ(caissier, 's-1', new Date('2026-12-26T20:00:00Z'));
    expect(z.chiffreAffairesGnf).toBe(58_000);
    expect(z.partAssureurGnf).toBe(10_000);
    expect(z.encaissementsParMode).toEqual([
      { modePaiement: 'ESPECES', montantGnf: 28_000, nombre: 3 },
      { modePaiement: 'ORANGE_MONEY', montantGnf: 20_000, nombre: 1 },
    ]);
    expect(z.ventesAnnulees[0]).toMatchObject({ numero: 'VE-9', motifAnnulation: 'Erreur de produit' });
    expect(z.nomStructure).toBe('Pharmacie du Port');
  });
});

describe('controleSoir', () => {
  it('reserve au titulaire', async () => {
    await expect(controleSoir(caissier)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rassemble caisses ouvertes, ecarts, annulations et sorties en attente', async () => {
    estTitulaire.mockResolvedValue(true);
    prisma.sessionCaisse.findMany
      .mockResolvedValueOnce([session])
      .mockResolvedValueOnce([{ ...session, id: 's-2', statut: 'CLOTUREE', ecartGnf: -500 }]);
    prisma.venteComptoir.findMany.mockResolvedValue([]);
    prisma.mouvementCaisse.findMany.mockResolvedValue([mouvement()]);
    prisma.venteComptoir.count.mockResolvedValue(2);
    prisma.remboursementVente.aggregate.mockResolvedValue({ _sum: { montantGnf: 3_000 }, _count: 1 });
    const c = await controleSoir(caissier, '2026-12-26');
    expect(c.date).toBe('2026-12-26');
    expect(c.caissesOuvertes).toHaveLength(1);
    expect(c.caissesAvecEcart.map((s) => s.id)).toEqual(['s-2']);
    expect(c.sortiesEnAttente[0]?.statut).toBe('EN_ATTENTE');
    expect(c.ventesEnAttente).toBe(2);
    expect(c.remboursements).toEqual({ nombre: 1, montantGnf: 3_000 });
  });
});
