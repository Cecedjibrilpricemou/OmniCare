// Les cliniques, lot 8b : la releve des equipes de soins (2026-12-04).
//
// Ce que ce fichier tient :
//   - deux gardes, jour et nuit, aux heures de l'etablissement (7 h et 19 h
//     sans reglage) ; la nuit court jusqu'au matin ;
//   - une releve par patient et par garde, ecrite par un soignant ;
//   - l'equipe qui arrive voit la releve de la garde precedente et les soins
//     pas faits ou jamais notes ; « pris connaissance » une fois par soignant ;
//   - seul l'administrateur regle les heures ; ni l'accueil ni la caisse ne
//     lisent la releve.
jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    sejour: { findFirst: jest.fn(), findMany: jest.fn() },
    equipesSoins: { findUnique: jest.fn(), upsert: jest.fn() },
    releveSoins: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    lectureReleve: { findMany: jest.fn(), createMany: jest.fn() },
  };
  return { prisma };
});
jest.mock('../src/services/metiers.service', () => ({ mesPermissions: jest.fn(async () => ({ metier: null, permissions: null, idServices: null })) }));

import { Prisma } from '../src/config/generated/client/client';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';
import {
  ecrireReleve, enregistrerEquipes, gardeA, gardePrecedente, lireEquipes, prendreConnaissance, releveEquipe, relevesDuSejour,
} from '../src/services/releve.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };

const qui = (role: string, userId = 'u-inf') => ({ userId, role, sessionId: 's' }) as never;
const d = (iso: string) => new Date(iso);
const H = { debutJour: 7, debutNuit: 19 };

const RELEVE = (p: Record<string, unknown> = {}) => ({
  id: 'rl-1', equipe: 'NUIT', debutEquipe: d('2026-12-05T19:00:00Z'), texte: 'Nuit calme, fievre tombee a 2 h', idAuteur: 'u-nuit',
  creeLe: d('2026-12-06T06:40:00Z'), _count: { lectures: 1 }, ...p,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'st-1' });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-nuit', prenom: 'Fanta', nom: 'Sylla' }]);
  prisma.equipesSoins.findUnique.mockResolvedValue(null);
  prisma.lectureReleve.findMany.mockResolvedValue([]);
});

describe('les gardes', () => {
  it('le jour de 7 h a 19 h, la nuit jusqu au matin', () => {
    expect(gardeA(d('2026-12-06T09:30:00Z'), H)).toEqual({ equipe: 'JOUR', debut: d('2026-12-06T07:00:00Z'), fin: d('2026-12-06T19:00:00Z') });
    expect(gardeA(d('2026-12-06T22:00:00Z'), H)).toEqual({ equipe: 'NUIT', debut: d('2026-12-06T19:00:00Z'), fin: d('2026-12-07T07:00:00Z') });
    expect(gardeA(d('2026-12-07T03:00:00Z'), H)).toEqual({ equipe: 'NUIT', debut: d('2026-12-06T19:00:00Z'), fin: d('2026-12-07T07:00:00Z') });
    expect(gardeA(d('2026-12-07T07:00:00Z'), H).equipe).toBe('JOUR');
  });

  it('la garde precedente', () => {
    expect(gardePrecedente(gardeA(d('2026-12-06T09:30:00Z'), H), H)).toEqual({ equipe: 'NUIT', debut: d('2026-12-05T19:00:00Z'), fin: d('2026-12-06T07:00:00Z') });
    expect(gardePrecedente(gardeA(d('2026-12-06T20:00:00Z'), H), H).equipe).toBe('JOUR');
  });
});

describe('les heures des equipes', () => {
  it('sans reglage : 7 h et 19 h', async () => {
    const v = await lireEquipes(qui('INFIRMIER'));
    expect([v.debutJour, v.debutNuit]).toEqual([7, 19]);
  });

  it('seul l administrateur les regle, le jour avant la nuit', async () => {
    await expect(enregistrerEquipes(qui('INFIRMIER'), { debutJour: 8, debutNuit: 20 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(enregistrerEquipes(qui('ADMIN_STRUCTURE', 'u-adm'), { debutJour: 20, debutNuit: 8 })).rejects.toBeInstanceOf(ValidationError);
    const v = await enregistrerEquipes(qui('ADMIN_STRUCTURE', 'u-adm'), { debutJour: 8, debutNuit: 20 });
    expect(prisma.equipesSoins.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { idStructure: 'st-1' }, update: { debutJour: 8, debutNuit: 20, idModifiePar: 'u-adm' },
    }));
    expect([v.debutJour, v.debutNuit]).toEqual([8, 20]);
  });
});

describe('ecrire la releve', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] });
    jest.setSystemTime(d('2026-12-06T18:30:00Z'));
    prisma.sejour.findFirst.mockResolvedValue({ id: 'ho-2', statut: 'EN_COURS', idStructure: 'st-1' });
    prisma.releveSoins.findMany.mockResolvedValue([]);
  });

  it('ni l accueil ni la caisse', async () => {
    await expect(ecrireReleve(qui('AGENT_ACCUEIL'), 'ho-2', { texte: 'RAS' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(relevesDuSejour(qui('CAISSIER'), 'ho-2')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('pour la garde en cours, texte nettoye', async () => {
    await ecrireReleve(qui('INFIRMIER'), 'ho-2', { texte: '  Tension stable, a jeun pour demain  ' });
    expect(prisma.releveSoins.create).toHaveBeenCalledWith({ data: {
      idSejour: 'ho-2', equipe: 'JOUR', debutEquipe: d('2026-12-06T07:00:00Z'), texte: 'Tension stable, a jeun pour demain', idAuteur: 'u-inf',
    } });
  });

  it('une seule par garde', async () => {
    prisma.releveSoins.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    await expect(ecrireReleve(qui('INFIRMIER'), 'ho-2', { texte: 'RAS ce soir' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('plus apres la sortie', async () => {
    prisma.sejour.findFirst.mockResolvedValue({ id: 'ho-2', statut: 'TERMINE', idStructure: 'st-1' });
    await expect(ecrireReleve(qui('INFIRMIER'), 'ho-2', { texte: 'RAS ce soir' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('a ecrire tant que la garde en cours n a pas la sienne', async () => {
    prisma.releveSoins.findMany.mockResolvedValue([RELEVE()]);
    expect((await relevesDuSejour(qui('INFIRMIER'), 'ho-2')).aEcrire).toBe(true);
    prisma.releveSoins.findMany.mockResolvedValue([RELEVE({ id: 'rl-2', equipe: 'JOUR', debutEquipe: d('2026-12-06T07:00:00Z') }), RELEVE()]);
    const v = await relevesDuSejour(qui('INFIRMIER'), 'ho-2');
    expect(v.aEcrire).toBe(false);
    expect(v.releves[1]).toMatchObject({ auteur: 'Fanta Sylla', lectures: 1, luParMoi: false });
  });
});

describe('l equipe qui arrive', () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] });
    jest.setSystemTime(d('2026-12-06T07:30:00Z'));
  });

  const SEJOUR = (p: Record<string, unknown> = {}) => ({
    id: 'ho-2', patient: { utilisateur: { prenom: 'Moussa', nom: 'Camara' } },
    mouvements: [{ codeLit: '101-A', lit: { chambre: { service: { nom: 'Medecine' } } } }],
    releves: [RELEVE()],
    lignesPlan: [{
      libelle: 'Ceftriaxone 1 g', type: 'MEDICAMENT', heures: [0, 6, 22], siBesoin: false, debut: d('2026-12-05T10:00:00Z'), fin: null, arreteeLe: null,
      administrations: [
        { prevueLe: d('2026-12-05T22:00:00Z'), statut: 'FAIT', motif: null },
        { prevueLe: d('2026-12-06T00:00:00Z'), statut: 'NON_FAIT', motif: 'patient endormi' },
      ],
    }],
    ...p,
  });

  it('voit la releve de la nuit et ce qui n a pas ete fait', async () => {
    prisma.sejour.findMany.mockResolvedValue([SEJOUR()]);
    const [v] = await releveEquipe(qui('INFIRMIER'));
    expect(prisma.sejour.findMany.mock.calls[0][0].select.releves.where).toEqual({ debutEquipe: d('2026-12-05T19:00:00Z') });
    expect(v.releve).toMatchObject({ texte: 'Nuit calme, fievre tombee a 2 h', auteur: 'Fanta Sylla', luParMoi: false });
    // 22 h fait ; minuit pas fait (motif) ; 6 h jamais note.
    expect(v.nonFaits).toEqual([
      { libelle: 'Ceftriaxone 1 g', prevueLe: '2026-12-06T00:00:00.000Z', motif: 'patient endormi' },
      { libelle: 'Ceftriaxone 1 g', prevueLe: '2026-12-06T06:00:00.000Z', motif: null },
    ]);
  });

  it('a lire d abord : la releve pas encore lue', async () => {
    prisma.sejour.findMany.mockResolvedValue([
      SEJOUR({ id: 'ho-1', releves: [RELEVE({ id: 'rl-9' })], lignesPlan: [], mouvements: [] }),
      SEJOUR({ id: 'ho-3', releves: [], lignesPlan: [], mouvements: [] }),
      SEJOUR({ id: 'ho-2' }),
    ]);
    prisma.lectureReleve.findMany.mockResolvedValue([{ idReleve: 'rl-9' }]);
    const v = await releveEquipe(qui('INFIRMIER'));
    expect(v.map((x) => x.idSejour)).toEqual(['ho-2', 'ho-1', 'ho-3']);
    expect(v[1].releve?.luParMoi).toBe(true);
  });

  it('pris connaissance : une fois, dans son perimetre', async () => {
    prisma.releveSoins.findFirst.mockResolvedValue({ id: 'rl-1' });
    expect(await prendreConnaissance(qui('INFIRMIER'), 'rl-1')).toEqual({ lu: true });
    expect(prisma.lectureReleve.createMany).toHaveBeenCalledWith({ data: [{ idReleve: 'rl-1', idUtilisateur: 'u-inf' }], skipDuplicates: true });
    prisma.releveSoins.findFirst.mockResolvedValue(null);
    await expect(prendreConnaissance(qui('INFIRMIER'), 'rl-x')).rejects.toThrow('Releve introuvable');
  });
});
