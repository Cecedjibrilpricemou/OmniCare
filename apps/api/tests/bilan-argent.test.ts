// Les bilans des structures (2026-12-31) : ce que chaque structure a encaisse
// par paiement mobile, sur un mois, un trimestre ou une annee.
//
// Ce que ce fichier tient :
//   - la periode : un mois, un trimestre, une annee, rien d'autre ;
//   - un mois arrete compte pour ce qui a ete arrete ; le reste est provisoire ;
//   - une regularisation en attente compte une seule fois, dans son mois ;
//   - les totaux par type et pour toute la plateforme ;
//   - les paiements demo n'entrent jamais, ni au bilan ni au releve ;
//   - le detail d'une structure : par origine, par mois, par jour pour un mois.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    structureSante: { findUnique: jest.fn(), findMany: jest.fn() },
    historiqueCommission: { findMany: jest.fn() },
    venteComptoir: { findMany: jest.fn() },
    encaissementVisite: { findMany: jest.fn() },
    facture: { findMany: jest.fn() },
    ligneReleve: { findMany: jest.fn() },
    releveMensuel: { findMany: jest.fn(), findUnique: jest.fn() },
    regularisationReleve: { findMany: jest.fn() },
  };
  return { prisma };
});
jest.mock('../src/config/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() } }));
jest.mock('../src/services/vente.service', () => ({ estTitulaire: jest.fn(async () => true) }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(async () => undefined) }));
jest.mock('../src/services/email.service', () => ({ envoyerAvisStructure: jest.fn(async () => undefined) }));

import { bilanStructure, bilanStructures, periodeBilan } from '../src/services/bilan-argent.service';
import { paiementsDuMois } from '../src/services/argent.service';
import { NotFoundError, ValidationError } from '../src/utils/app-error';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const J = (s: string) => new Date(s);
const FIN_ANNEE = J('2026-12-31T12:00:00Z');

const STRUCTURES = [
  { id: 'ph-1', nom: 'Pharmacie du Port', type: 'PHARMACIE', compteReversement: { numeroMobileMoney: '620000000' } },
  { id: 'cl-1', nom: 'Clinique Test', type: 'CLINIQUE', compteReversement: null },
];

/** Octobre arrete pour la pharmacie : 3 paiements, 100 000 encaisses. */
const ARRETE_OCTOBRE = {
  id: 'rel-10', idStructure: 'ph-1', mois: '2026-10', encaisseGnf: 100_000, rembourseGnf: 0, commissionGnf: 2_000,
  regularisationGnf: 0, aReverserGnf: 98_000, _count: { lignes: 3 },
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.historiqueCommission.findMany.mockResolvedValue([{ typeStructure: 'PHARMACIE', idStructure: null, tauxBp: 200, creeLe: J('2026-01-01') }]);
  prisma.structureSante.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
    STRUCTURES.filter((s) => where.id.in.includes(s.id)));
  prisma.structureSante.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => STRUCTURES.find((s) => s.id === where.id) ?? null);
  prisma.releveMensuel.findMany.mockResolvedValue([ARRETE_OCTOBRE]);
  // Decembre, pas encore arrete : une vente a la pharmacie, une visite a la clinique (10 000 rendus).
  prisma.venteComptoir.findMany.mockResolvedValue([
    { id: 'v-1', idStructure: 'ph-1', montantPatientGnf: 50_000, creeLe: J('2026-12-05T10:00:00Z'), remboursements: [] },
  ]);
  prisma.encaissementVisite.findMany.mockResolvedValue([
    { id: 'e-1', idStructure: 'cl-1', montantGnf: 30_000, creeLe: J('2026-12-06T10:00:00Z'), remboursementSeance: { montantGnf: 10_000 } },
  ]);
  prisma.facture.findMany.mockResolvedValue([]);
  prisma.regularisationReleve.findMany.mockResolvedValue([
    { idStructure: 'ph-1', montantGnf: 5_000, creeLe: J('2026-12-10T10:00:00Z') },
  ]);
  // Rien de deja arrete parmi les paiements de decembre ; les lignes d'octobre pour le detail.
  prisma.ligneReleve.findMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
    if (where['idSource']) return [];
    return [
      { source: 'VENTE', jour: J('2026-10-02T09:00:00Z'), montantGnf: 40_000, rembourseGnf: 0, commissionGnf: 800, releve: { mois: '2026-10' } },
      { source: 'VENTE', jour: J('2026-10-03T09:00:00Z'), montantGnf: 20_000, rembourseGnf: 0, commissionGnf: 400, releve: { mois: '2026-10' } },
      { source: 'COMMANDE', jour: J('2026-10-04T09:00:00Z'), montantGnf: 40_000, rembourseGnf: 0, commissionGnf: 800, releve: { mois: '2026-10' } },
    ];
  });
});

describe('la periode', () => {
  it('un mois, un trimestre, une annee', () => {
    expect(periodeBilan('2026-11')).toMatchObject({ type: 'MOIS', mois: ['2026-11'] });
    expect(periodeBilan('2026-T4')).toMatchObject({ type: 'TRIMESTRE', mois: ['2026-10', '2026-11', '2026-12'] });
    expect(periodeBilan('2026-T1').mois).toEqual(['2026-01', '2026-02', '2026-03']);
    const annee = periodeBilan('2026');
    expect(annee.type).toBe('ANNEE');
    expect(annee.mois).toHaveLength(12);
    expect(annee.debut).toEqual(J('2026-01-01T00:00:00Z'));
    expect(annee.fin).toEqual(J('2027-01-01T00:00:00Z'));
  });

  it('rien d autre', () => {
    for (const p of ['2026-T5', '2026-T0', '26', '2026-13', '2026-1', '', 'tout']) {
      expect(() => periodeBilan(p)).toThrow(ValidationError);
    }
  });
});

describe('le bilan de toutes les structures', () => {
  it('additionne l arrete et le provisoire, regularisation comprise une seule fois', async () => {
    const b = await bilanStructures('2026-T4', FIN_ANNEE);
    const ph = b.structures.find((s) => s.idStructure === 'ph-1')!;
    // Octobre arrete (98 000) + decembre : 50 000 - 2 % (1 000) + 5 000 de regularisation.
    expect(ph).toMatchObject({
      nomStructure: 'Pharmacie du Port', typeStructure: 'PHARMACIE', compteRenseigne: true, provisoire: true,
      paiements: 4, encaisseGnf: 150_000, rembourseGnf: 0, commissionGnf: 3_000, regularisationGnf: 5_000, aReverserGnf: 152_000,
    });
    const cl = b.structures.find((s) => s.idStructure === 'cl-1')!;
    expect(cl).toMatchObject({ compteRenseigne: false, paiements: 1, encaisseGnf: 30_000, rembourseGnf: 10_000, commissionGnf: 0, aReverserGnf: 20_000 });
    // Le plus a reverser en tete.
    expect(b.structures.map((s) => s.idStructure)).toEqual(['ph-1', 'cl-1']);
  });

  it('les totaux par type et pour toute la plateforme', async () => {
    const b = await bilanStructures('2026-T4', FIN_ANNEE);
    expect(b).toMatchObject({ periode: '2026-T4', type: 'TRIMESTRE', mois: ['2026-10', '2026-11', '2026-12'], provisoire: true });
    expect(b.total).toEqual({ paiements: 5, encaisseGnf: 180_000, rembourseGnf: 10_000, commissionGnf: 3_000, regularisationGnf: 5_000, aReverserGnf: 172_000 });
    expect(b.parType).toEqual([
      { typeStructure: 'PHARMACIE', structures: 1, paiements: 4, encaisseGnf: 150_000, rembourseGnf: 0, commissionGnf: 3_000, regularisationGnf: 5_000, aReverserGnf: 152_000 },
      { typeStructure: 'CLINIQUE', structures: 1, paiements: 1, encaisseGnf: 30_000, rembourseGnf: 10_000, commissionGnf: 0, regularisationGnf: 0, aReverserGnf: 20_000 },
    ]);
  });

  it('un mois fini et arrete n est plus provisoire', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([]);
    prisma.encaissementVisite.findMany.mockResolvedValue([]);
    prisma.regularisationReleve.findMany.mockResolvedValue([]);
    const b = await bilanStructures('2026-10', FIN_ANNEE);
    expect(b.provisoire).toBe(false);
    expect(b.structures).toEqual([expect.objectContaining({ idStructure: 'ph-1', provisoire: false, aReverserGnf: 98_000, paiements: 3 })]);
  });

  it('ne lit que les mois de la periode', async () => {
    await bilanStructures('2026-T4', FIN_ANNEE);
    expect(prisma.releveMensuel.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { mois: { in: ['2026-10', '2026-11', '2026-12'] } } }));
    expect(prisma.venteComptoir.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ creeLe: { gte: J('2026-10-01T00:00:00Z'), lt: J('2027-01-01T00:00:00Z') } }),
    }));
  });

  it('aucune structure : un bilan vide, pas une erreur', async () => {
    prisma.releveMensuel.findMany.mockResolvedValue([]);
    prisma.venteComptoir.findMany.mockResolvedValue([]);
    prisma.encaissementVisite.findMany.mockResolvedValue([]);
    prisma.regularisationReleve.findMany.mockResolvedValue([]);
    const b = await bilanStructures('2025', FIN_ANNEE);
    expect(b.structures).toEqual([]);
    expect(b.total.aReverserGnf).toBe(0);
  });
});

describe('les paiements demo', () => {
  const SANS_DEMO = { NOT: { idOperation: { startsWith: 'demo:' } } };

  it('n entrent pas au bilan', async () => {
    await bilanStructures('2026-12', FIN_ANNEE);
    for (const table of ['venteComptoir', 'encaissementVisite', 'facture']) {
      expect(prisma[table]!.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining(SANS_DEMO) }));
    }
  });

  it('n entrent pas non plus au releve du mois', async () => {
    await paiementsDuMois('2026-12');
    for (const table of ['venteComptoir', 'encaissementVisite', 'facture']) {
      expect(prisma[table]!.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining(SANS_DEMO) }));
    }
  });
});

describe("le detail d'une structure", () => {
  it('par origine et par mois sur un trimestre, sans le detail par jour', async () => {
    const d = await bilanStructure('ph-1', '2026-T4', FIN_ANNEE);
    expect(d.structure).toMatchObject({ idStructure: 'ph-1', encaisseGnf: 150_000, aReverserGnf: 152_000, provisoire: true });
    expect(d.parSource).toEqual([
      { source: 'VENTE', paiements: 3, encaisseGnf: 110_000, rembourseGnf: 0, commissionGnf: 2_200 },
      { source: 'COMMANDE', paiements: 1, encaisseGnf: 40_000, rembourseGnf: 0, commissionGnf: 800 },
    ]);
    expect(d.parMois).toEqual([
      { mois: '2026-10', provisoire: false, paiements: 3, encaisseGnf: 100_000, rembourseGnf: 0, commissionGnf: 2_000, regularisationGnf: 0, aReverserGnf: 98_000 },
      { mois: '2026-11', provisoire: false, paiements: 0, encaisseGnf: 0, rembourseGnf: 0, commissionGnf: 0, regularisationGnf: 0, aReverserGnf: 0 },
      { mois: '2026-12', provisoire: true, paiements: 1, encaisseGnf: 50_000, rembourseGnf: 0, commissionGnf: 1_000, regularisationGnf: 5_000, aReverserGnf: 54_000 },
    ]);
    expect(d.parJour).toEqual([]);
    // Seule la structure demandee est lue.
    expect(prisma.venteComptoir.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ idStructure: 'ph-1' }) }));
  });

  it('par jour pour un mois', async () => {
    prisma.releveMensuel.findMany.mockResolvedValue([]);
    const d = await bilanStructure('ph-1', '2026-12', FIN_ANNEE);
    expect(d.parJour).toEqual([{ jour: '2026-12-05', encaisseGnf: 50_000, rembourseGnf: 0, commissionGnf: 1_000, paiements: 1 }]);
  });

  it('une structure inconnue', async () => {
    await expect(bilanStructure('inconnue', '2026-12', FIN_ANNEE)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('la route', () => {
  it('accepte un mois, un trimestre, une annee ; rien d autre', () => {
    // Importe ici : le schema ne touche pas aux mocks.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { periodeBilanQuerySchema } = require('../src/validators/api.schemas') as typeof import('../src/validators/api.schemas');
    for (const ok of ['2026-12', '2026-T3', '2026']) expect(periodeBilanQuerySchema.safeParse({ periode: ok }).success).toBe(true);
    for (const ko of ['2026-T5', '2026-13', '26', 'tout']) expect(periodeBilanQuerySchema.safeParse({ periode: ko }).success).toBe(false);
    expect(periodeBilanQuerySchema.safeParse({ periode: '2026', autre: 1 }).success).toBe(false);
  });
});
