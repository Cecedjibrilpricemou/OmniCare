// R1 / R2 (2026-12-26) : commission, compte de reversement, releve mensuel.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn() },
    structureSante: { findUnique: jest.fn(), findMany: jest.fn() },
    historiqueCommission: { findMany: jest.fn(), create: jest.fn() },
    compteReversement: { findUnique: jest.fn(), update: jest.fn(), upsert: jest.fn() },
    venteComptoir: { findMany: jest.fn() },
    encaissementVisite: { findMany: jest.fn() },
    facture: { findMany: jest.fn() },
    ligneReleve: { findMany: jest.fn(), createMany: jest.fn() },
    releveMensuel: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn() },
    regularisationReleve: { findMany: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() } }));
jest.mock('../src/services/vente.service', () => ({ estTitulaire: jest.fn(async () => true) }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(async () => undefined) }));
jest.mock('../src/services/email.service', () => ({ envoyerAvisStructure: jest.fn(async () => undefined) }));
jest.mock('../src/utils/password.utils', () => ({ verifyPassword: jest.fn(async (mdp: string) => mdp === 'bon-mot') }));

import {
  arreterMois, changerCompte, commissionDe, fixerCommission, masquer, mesReleves, monCompte, tauxA,
} from '../src/services/argent.service';
import { ConflictError, ForbiddenError, UnauthorizedError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const { envoyerAvisStructure } = jest.requireMock('../src/services/email.service') as { envoyerAvisStructure: M };
const { estTitulaire } = jest.requireMock('../src/services/vente.service') as { estTitulaire: M };

const titulaire = { userId: 'u-tit', role: 'PHARMACIEN' } as unknown as JwtPayload;
const admin = { userId: 'u-admin', role: 'SUPER_ADMIN' } as unknown as JwtPayload;
const J = (s: string) => new Date(s);

beforeEach(() => {
  jest.clearAllMocks();
  estTitulaire.mockResolvedValue(true);
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-1', email: 'titulaire@exemple.test', motDePasseHash: 'h', structure: { nom: 'Pharmacie du Port', type: 'PHARMACIE' } });
  prisma.historiqueCommission.findMany.mockResolvedValue([]);
  prisma.venteComptoir.findMany.mockResolvedValue([]);
  prisma.encaissementVisite.findMany.mockResolvedValue([]);
  prisma.facture.findMany.mockResolvedValue([]);
  prisma.ligneReleve.findMany.mockResolvedValue([]);
  prisma.regularisationReleve.findMany.mockResolvedValue([]);
  prisma.releveMensuel.findMany.mockResolvedValue([]);
});

describe('le taux', () => {
  const historique = [
    { typeStructure: 'PHARMACIE' as const, idStructure: null, tauxBp: 300, creeLe: J('2026-12-01') },
    { typeStructure: 'PHARMACIE' as const, idStructure: null, tauxBp: 500, creeLe: J('2026-12-15') },
    { typeStructure: null, idStructure: 'ph-1', tauxBp: 100, creeLe: J('2026-12-20') },
    { typeStructure: null, idStructure: 'ph-1', tauxBp: null, creeLe: J('2026-12-25') },
  ];
  it('est celui en vigueur quand le paiement est recu, exception comprise', () => {
    expect(tauxA(historique, 'ph-1', 'PHARMACIE', J('2026-11-30'))).toBe(0);
    expect(tauxA(historique, 'ph-1', 'PHARMACIE', J('2026-12-10'))).toBe(300);
    expect(tauxA(historique, 'ph-1', 'PHARMACIE', J('2026-12-16'))).toBe(500);
    expect(tauxA(historique, 'ph-1', 'PHARMACIE', J('2026-12-21'))).toBe(100);
    expect(tauxA(historique, 'ph-2', 'PHARMACIE', J('2026-12-21'))).toBe(500);
    // L'exception retiree : le taux du type revient.
    expect(tauxA(historique, 'ph-1', 'PHARMACIE', J('2026-12-26'))).toBe(500);
  });

  it('la commission s arrondit au franc', () => {
    expect(commissionDe(10_001, 250)).toBe(250);
  });

  it('une exception demande un motif ; un type a toujours un taux', async () => {
    prisma.structureSante.findUnique.mockResolvedValue({ type: 'PHARMACIE' });
    await expect(fixerCommission(admin, { idStructure: 'ph-1', tauxBp: 100 })).rejects.toBeInstanceOf(ValidationError);
    await expect(fixerCommission(admin, { typeStructure: 'PHARMACIE', tauxBp: null })).rejects.toBeInstanceOf(ValidationError);
    await expect(fixerCommission(admin, { typeStructure: 'PHARMACIE', idStructure: 'ph-1', tauxBp: 1 })).rejects.toBeInstanceOf(ValidationError);
    prisma.historiqueCommission.findMany.mockResolvedValue([]);
    await fixerCommission(admin, { typeStructure: 'PHARMACIE', tauxBp: 250 });
    expect(prisma.historiqueCommission.create).toHaveBeenCalledWith({ data: expect.objectContaining({ typeStructure: 'PHARMACIE', tauxBp: 250, idAuteur: 'u-admin' }) });
  });
});

describe('le compte de reversement', () => {
  it('reserve au responsable', async () => {
    estTitulaire.mockResolvedValue(false);
    await expect(monCompte(titulaire)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('demande le mot de passe, attend 48 h et previent par e-mail', async () => {
    await expect(changerCompte(titulaire, { operateur: 'ORANGE_MONEY', numero: '620112233', motDePasse: 'faux' })).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(changerCompte(titulaire, { operateur: 'ORANGE_MONEY', numero: '12345', motDePasse: 'bon-mot' })).rejects.toBeInstanceOf(ValidationError);
    prisma.compteReversement.upsert.mockImplementation(async ({ create }: { create: Record<string, unknown> }) => ({ operateur: null, numeroMobileMoney: null, ...create }));
    const maintenant = J('2026-12-26T10:00:00Z');
    const vue = await changerCompte(titulaire, { operateur: 'ORANGE_MONEY', numero: '+224 620 11 22 33', motDePasse: 'bon-mot' }, maintenant);
    expect(prisma.compteReversement.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ numeroEnAttente: '620112233', applicableLe: J('2026-12-28T10:00:00Z') }),
    }));
    expect(vue.numero).toBeNull();
    expect(vue.enAttente?.numero).toBe('62•••••33');
    expect(envoyerAvisStructure).toHaveBeenCalledWith(expect.objectContaining({ destinataire: 'titulaire@exemple.test' }));
  });

  it('le numero en attente prend la place apres 48 h', async () => {
    prisma.compteReversement.findUnique.mockResolvedValue({ operateur: 'MTN_MOMO', numeroMobileMoney: '660000000', operateurEnAttente: 'ORANGE_MONEY', numeroEnAttente: '620112233', applicableLe: J('2026-12-28T10:00:00Z') });
    prisma.compteReversement.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => data);
    const vue = await monCompte(titulaire, J('2026-12-28T10:00:01Z'));
    expect(vue).toEqual({ operateur: 'ORANGE_MONEY', numero: '62•••••33', enAttente: null });
  });

  it('masque le numero', () => {
    expect(masquer('620112233')).toBe('62•••••33');
    expect(masquer(null)).toBeNull();
  });
});

describe('le releve', () => {
  beforeEach(() => {
    prisma.historiqueCommission.findMany.mockResolvedValue([{ typeStructure: 'PHARMACIE', idStructure: null, tauxBp: 200, creeLe: J('2026-01-01') }]);
    prisma.venteComptoir.findMany.mockResolvedValue([
      { id: 'v-1', idStructure: 'ph-1', montantPatientGnf: 100_000, creeLe: J('2026-12-02T10:00:00Z'), remboursements: [{ montantGnf: 10_000, modePaiement: 'ORANGE_MONEY' }, { montantGnf: 5_000, modePaiement: 'ESPECES' }] },
      { id: 'v-2', idStructure: 'ph-1', montantPatientGnf: 50_000, creeLe: J('2026-12-02T15:00:00Z'), remboursements: [] },
    ]);
    prisma.facture.findMany.mockResolvedValue([
      { id: 'f-1', montantGnf: 30_000, payeeLe: J('2026-12-05T09:00:00Z'), statut: 'PAYEE', commande: { idPharmacie: 'ph-1' } },
    ]);
  });

  it('en ligne moins rendu par mobile money moins commission ; les especes rendues restent dues', async () => {
    prisma.regularisationReleve.findMany.mockResolvedValue([{ montantGnf: -1_000, motif: 'Erreur de novembre', creeLe: J('2026-12-03') }]);
    const r = await mesReleves(titulaire, J('2026-12-26T10:00:00Z'));
    expect(r.courant).toMatchObject({ mois: '2026-12', arrete: false, encaisseGnf: 180_000, rembourseGnf: 10_000, commissionGnf: 3_600, regularisationGnf: -1_000, aReverserGnf: 165_400 });
    expect(r.courant.jours.map((j) => [j.jour, j.paiements])).toEqual([['2026-12-02', 2], ['2026-12-05', 1]]);
  });

  it('un paiement deja arrete ne compte plus', async () => {
    prisma.ligneReleve.findMany.mockResolvedValue([{ source: 'VENTE', idSource: 'v-1' }]);
    const r = await mesReleves(titulaire, J('2026-12-26T10:00:00Z'));
    expect(r.courant.encaisseGnf).toBe(80_000);
  });

  it('un mois ne s arrete qu une fois termine ; l arret fige les lignes', async () => {
    await expect(arreterMois(admin, '2026-12', J('2026-12-26T10:00:00Z'))).rejects.toBeInstanceOf(ConflictError);
    prisma.structureSante.findMany.mockResolvedValue([{ id: 'ph-1', type: 'PHARMACIE' }]);
    prisma.releveMensuel.create.mockResolvedValue({ id: 'rm-1' });
    const r = await arreterMois(admin, '2026-12', J('2027-01-01T00:00:01Z'));
    expect(r).toEqual({ arretes: 1 });
    expect(prisma.releveMensuel.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ mois: '2026-12', aReverserGnf: 166_400, commissionGnf: 3_600 }) }));
    expect(prisma.ligneReleve.createMany).toHaveBeenCalledWith({ data: expect.arrayContaining([expect.objectContaining({ idSource: 'v-1', tauxBp: 200, commissionGnf: 2_000, rembourseGnf: 10_000 })]) });
  });
});
