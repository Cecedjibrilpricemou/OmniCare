// A2 (2026-12-26) : la pharmacie de garde, declaree par son titulaire.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    gardePharmacie: {
      findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn(),
      deleteMany: jest.fn(), findUniqueOrThrow: jest.fn(),
    },
    structureSante: { groupBy: jest.fn() },
    $queryRaw: jest.fn(async () => [{}]),
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/services/email.service', () => ({ envoyerAvisStructure: jest.fn(async () => undefined) }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(async () => undefined) }));

import {
  avecGarde, declarerGarde, envoyerRappelsGarde, finirGarde, gardesPourLAdmin, lireDateHeure,
  mesGardes, modifierGarde, supprimerGarde,
} from '../src/services/gardes-pharmacie.service';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';
import type { EtatOuverture } from '../src/utils/horaires';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findMany: M };
    gardePharmacie: { findMany: M; findFirst: M; create: M; updateMany: M; deleteMany: M; findUniqueOrThrow: M };
    structureSante: { groupBy: M };
    $queryRaw: M;
  };
};
const { envoyerAvisStructure } = jest.requireMock('../src/services/email.service') as { envoyerAvisStructure: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

const titulaire = { userId: 'u-tit', role: 'PHARMACIEN' } as unknown as JwtPayload;
const MAINTENANT = new Date('2026-12-26T10:00:00Z'); // un samedi
const FERME: EtatOuverture = { ouvert: false, fermeA: null, permanent: false, prochaine: { dansJours: 2, heure: '08:00' } };

function membre(role: 'TITULAIRE' | 'ADJOINT', type = 'PHARMACIE') {
  prisma.utilisateur.findUnique.mockResolvedValue({
    idStructure: 'ph-1', structure: { type, nom: 'Pharmacie du Port' }, pharmacienProfile: { roleOfficine: role },
  });
}

function ligne(debut: string, fin: string, extra: Record<string, unknown> = {}) {
  return {
    id: 'g-1', debut: new Date(debut), fin: new Date(fin), finPrevue: null, motifFinAnticipee: null,
    creeLe: new Date('2026-12-20T10:00:00Z'), declarePar: { prenom: 'Awa', nom: 'Diallo' }, ...extra,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  membre('TITULAIRE');
  prisma.gardePharmacie.findFirst.mockResolvedValue(null);
});

describe('lireDateHeure', () => {
  it('lit une date et une heure de Conakry (UTC)', () => {
    expect(lireDateHeure('2026-12-27T20:00', 'Debut').toISOString()).toBe('2026-12-27T20:00:00.000Z');
  });
  it('refuse une date qui n existe pas', () => {
    expect(() => lireDateHeure('2026-02-31T20:00', 'Debut')).toThrow(ValidationError);
    expect(() => lireDateHeure('27/12/2026 20:00', 'Debut')).toThrow(ValidationError);
  });
});

describe('avecGarde', () => {
  it('une officine fermee mais de garde est ouverte jusqu a la fin de la garde', () => {
    const e = avecGarde(FERME, new Date('2026-12-28T08:00:00Z'), MAINTENANT);
    expect(e).toEqual({ ouvert: true, fermeA: '08:00', permanent: false, prochaine: null, garde: { fin: '2026-12-28T08:00:00.000Z', dansJours: 2 } });
  });
  it('sans garde, l etat ne change pas', () => {
    expect(avecGarde(FERME, undefined, MAINTENANT)).toBe(FERME);
    expect(avecGarde(FERME, new Date('2026-12-26T09:00:00Z'), MAINTENANT)).toBe(FERME);
  });
  it('une officine ouverte 24 h/24 garde son etat, avec l etiquette de garde', () => {
    const permanent: EtatOuverture = { ouvert: true, fermeA: null, permanent: true, prochaine: null };
    expect(avecGarde(permanent, new Date('2026-12-26T20:00:00Z'), MAINTENANT)).toMatchObject({ permanent: true, garde: { dansJours: 0 } });
  });
});

describe('declarerGarde', () => {
  const dto = { debut: '2026-12-27T20:00', fin: '2026-12-29T08:00' };

  it('le titulaire declare une garde', async () => {
    prisma.gardePharmacie.create.mockResolvedValue(ligne('2026-12-27T20:00:00Z', '2026-12-29T08:00:00Z'));
    const v = await declarerGarde(titulaire, dto, MAINTENANT);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.gardePharmacie.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { idStructure: 'ph-1', debut: new Date('2026-12-27T20:00:00Z'), fin: new Date('2026-12-29T08:00:00Z'), idDeclarePar: 'u-tit' },
    }));
    expect(v).toMatchObject({ statut: 'A_VENIR', declareePar: 'Awa Diallo', finieAvantLHeure: false });
  });

  it('un adjoint ne declare pas', async () => {
    membre('ADJOINT');
    await expect(declarerGarde(titulaire, dto, MAINTENANT)).rejects.toThrow(ForbiddenError);
  });

  it('hors pharmacie, refuse', async () => {
    membre('TITULAIRE', 'CLINIQUE');
    await expect(declarerGarde(titulaire, dto, MAINTENANT)).rejects.toThrow(ForbiddenError);
  });

  it.each([
    ['fin avant debut', { debut: '2026-12-27T20:00', fin: '2026-12-27T19:00' }],
    ['plus de 72 heures', { debut: '2026-12-27T20:00', fin: '2026-12-30T20:01' }],
    ['dans le passe', { debut: '2026-12-26T08:00', fin: '2026-12-26T20:00' }],
    ['plus de 90 jours a l avance', { debut: '2027-03-27T20:00', fin: '2027-03-28T08:00' }],
  ])('refuse : %s', async (_cas, mauvais) => {
    await expect(declarerGarde(titulaire, mauvais, MAINTENANT)).rejects.toThrow(ValidationError);
    expect(prisma.gardePharmacie.create).not.toHaveBeenCalled();
  });

  it('accepte une garde saisie un peu apres son debut', async () => {
    prisma.gardePharmacie.create.mockResolvedValue(ligne('2026-12-26T09:30:00Z', '2026-12-26T20:00:00Z'));
    await expect(declarerGarde(titulaire, { debut: '2026-12-26T09:30', fin: '2026-12-26T20:00' }, MAINTENANT)).resolves.toBeDefined();
  });

  it('refuse une garde qui en chevauche une autre', async () => {
    prisma.gardePharmacie.findFirst.mockResolvedValue({ id: 'g-0' });
    await expect(declarerGarde(titulaire, dto, MAINTENANT)).rejects.toThrow(ConflictError);
    expect(prisma.gardePharmacie.create).not.toHaveBeenCalled();
  });
});

describe('modifier, supprimer, finir', () => {
  it('une garde d une autre officine n existe pas', async () => {
    await expect(supprimerGarde(titulaire, 'g-x', MAINTENANT)).rejects.toThrow(NotFoundError);
  });

  it('ne modifie ni ne supprime une garde commencee', async () => {
    prisma.gardePharmacie.findFirst.mockResolvedValueOnce({ id: 'g-1', debut: new Date('2026-12-26T08:00:00Z'), fin: new Date('2026-12-26T20:00:00Z') });
    await expect(modifierGarde(titulaire, 'g-1', { debut: '2026-12-27T20:00', fin: '2026-12-28T08:00' }, MAINTENANT)).rejects.toThrow(ConflictError);
    prisma.gardePharmacie.findFirst.mockResolvedValueOnce({ id: 'g-1', debut: new Date('2026-12-26T08:00:00Z'), fin: new Date('2026-12-26T20:00:00Z') });
    await expect(supprimerGarde(titulaire, 'g-1', MAINTENANT)).rejects.toThrow(ConflictError);
    expect(prisma.gardePharmacie.deleteMany).not.toHaveBeenCalled();
  });

  it('supprime une garde a venir', async () => {
    prisma.gardePharmacie.findFirst.mockResolvedValueOnce({ id: 'g-1', debut: new Date('2026-12-27T20:00:00Z'), fin: new Date('2026-12-28T08:00:00Z') });
    prisma.gardePharmacie.deleteMany.mockResolvedValue({ count: 1 });
    await supprimerGarde(titulaire, 'g-1', MAINTENANT);
    expect(prisma.gardePharmacie.deleteMany).toHaveBeenCalledWith({ where: { id: 'g-1', debut: { gt: MAINTENANT } } });
  });

  it('modifie une garde a venir, sans se compter elle-meme dans les chevauchements', async () => {
    prisma.gardePharmacie.findFirst
      .mockResolvedValueOnce({ id: 'g-1', debut: new Date('2026-12-27T20:00:00Z'), fin: new Date('2026-12-28T08:00:00Z') })
      .mockResolvedValueOnce(null);
    prisma.gardePharmacie.updateMany.mockResolvedValue({ count: 1 });
    prisma.gardePharmacie.findUniqueOrThrow.mockResolvedValue(ligne('2026-12-27T21:00:00Z', '2026-12-28T09:00:00Z'));
    await modifierGarde(titulaire, 'g-1', { debut: '2026-12-27T21:00', fin: '2026-12-28T09:00' }, MAINTENANT);
    expect(prisma.gardePharmacie.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { not: 'g-1' } }) }));
  });

  it('ne finit pas une garde qui n a pas commence', async () => {
    prisma.gardePharmacie.findFirst.mockResolvedValueOnce({ id: 'g-1', debut: new Date('2026-12-27T20:00:00Z'), fin: new Date('2026-12-28T08:00:00Z') });
    await expect(finirGarde(titulaire, 'g-1', 'Fermeture imprevue', MAINTENANT)).rejects.toThrow(ConflictError);
  });

  it('finit une garde en cours maintenant, en gardant la fin prevue et le motif', async () => {
    prisma.gardePharmacie.findFirst.mockResolvedValueOnce({ id: 'g-1', debut: new Date('2026-12-26T08:00:00Z'), fin: new Date('2026-12-26T20:00:00Z') });
    prisma.gardePharmacie.updateMany.mockResolvedValue({ count: 1 });
    prisma.gardePharmacie.findUniqueOrThrow.mockResolvedValue(ligne('2026-12-26T08:00:00Z', '2026-12-26T10:00:00Z', {
      finPrevue: new Date('2026-12-26T20:00:00Z'), motifFinAnticipee: 'Coupure de courant',
    }));
    const v = await finirGarde(titulaire, 'g-1', '  Coupure de courant ', MAINTENANT);
    expect(prisma.gardePharmacie.updateMany).toHaveBeenCalledWith({
      where: { id: 'g-1', fin: { gt: MAINTENANT }, finPrevue: null },
      data: { fin: MAINTENANT, finPrevue: new Date('2026-12-26T20:00:00Z'), motifFinAnticipee: 'Coupure de courant', idFiniePar: 'u-tit' },
    });
    expect(v).toMatchObject({ statut: 'PASSEE', finieAvantLHeure: true, motifFinAnticipee: 'Coupure de courant' });
  });
});

describe('mesGardes', () => {
  it('l equipe lit les gardes ; seul le titulaire peut declarer', async () => {
    membre('ADJOINT');
    prisma.gardePharmacie.findMany
      .mockResolvedValueOnce([ligne('2026-12-26T08:00:00Z', '2026-12-26T20:00:00Z'), ligne('2026-12-27T20:00:00Z', '2026-12-28T08:00:00Z')])
      .mockResolvedValueOnce([ligne('2026-12-20T20:00:00Z', '2026-12-21T08:00:00Z')]);
    const v = await mesGardes(titulaire, MAINTENANT);
    expect(v.peutDeclarer).toBe(false);
    expect(v.aVenir.map((g) => g.statut)).toEqual(['EN_COURS', 'A_VENIR']);
    expect(v.passees[0]!.statut).toBe('PASSEE');
  });
});

describe('envoyerRappelsGarde', () => {
  const garde = {
    id: 'g-1', debut: new Date('2026-12-27T08:00:00Z'), fin: new Date('2026-12-27T20:00:00Z'),
    creeLe: new Date('2026-12-20T10:00:00Z'), idStructure: 'ph-1', structure: { nom: 'Pharmacie du Port' },
  };

  it('previent le titulaire la veille, par notification et e-mail, une seule fois', async () => {
    prisma.gardePharmacie.findMany.mockResolvedValue([garde]);
    prisma.gardePharmacie.updateMany.mockResolvedValue({ count: 1 });
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-tit', email: 'titulaire@exemple.test' }]);
    const r = await envoyerRappelsGarde(MAINTENANT);
    expect(r).toEqual({ examinees: 1, envoyes: 1 });
    expect(prisma.gardePharmacie.updateMany).toHaveBeenCalledWith({ where: { id: 'g-1', rappelEnvoyeLe: null }, data: { rappelEnvoyeLe: MAINTENANT } });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-tit', type: 'RAPPEL_GARDE', lienAction: '/pharmacien/gardes' }));
    expect(envoyerAvisStructure).toHaveBeenCalledWith(expect.objectContaining({ destinataire: 'titulaire@exemple.test', sujet: 'Votre garde commence demain' }));
    expect(notifierSansBloquer.mock.calls[0][0].contenu).toContain('dimanche 27/12 à 08:00');
  });

  it('pas de rappel pour une garde declaree moins de 24 heures avant', async () => {
    prisma.gardePharmacie.findMany.mockResolvedValue([{ ...garde, creeLe: new Date('2026-12-26T09:00:00Z') }]);
    prisma.gardePharmacie.updateMany.mockResolvedValue({ count: 1 });
    expect(await envoyerRappelsGarde(MAINTENANT)).toEqual({ examinees: 1, envoyes: 0 });
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('une garde deja prise par une autre instance n est pas rappelee deux fois', async () => {
    prisma.gardePharmacie.findMany.mockResolvedValue([garde]);
    prisma.gardePharmacie.updateMany.mockResolvedValue({ count: 0 });
    expect(await envoyerRappelsGarde(MAINTENANT)).toEqual({ examinees: 1, envoyes: 0 });
  });

  it('un e-mail en echec ne bloque pas la notification', async () => {
    prisma.gardePharmacie.findMany.mockResolvedValue([garde]);
    prisma.gardePharmacie.updateMany.mockResolvedValue({ count: 1 });
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-tit', email: 'titulaire@exemple.test' }]);
    envoyerAvisStructure.mockRejectedValueOnce(new Error('SMTP'));
    expect(await envoyerRappelsGarde(MAINTENANT)).toEqual({ examinees: 1, envoyes: 1 });
    expect(notifierSansBloquer).toHaveBeenCalled();
  });
});

describe('gardesPourLAdmin', () => {
  it('liste les gardes de chaque soir et signale les prefectures sans garde', async () => {
    prisma.gardePharmacie.findMany.mockResolvedValue([{
      id: 'g-1', debut: new Date('2026-12-26T20:00:00Z'), fin: new Date('2026-12-27T08:00:00Z'),
      structure: { id: 'ph-1', nom: 'Pharmacie du Port', prefecture: 'Conakry', commune: 'Kaloum', telephone: '620000000' },
    }]);
    prisma.structureSante.groupBy.mockResolvedValue([{ prefecture: 'Kindia', _count: { _all: 2 } }, { prefecture: 'Conakry', _count: { _all: 5 } }]);
    const v = await gardesPourLAdmin(MAINTENANT);
    expect(v.jours).toHaveLength(8);
    expect(v.jours[0]).toMatchObject({ date: '2026-12-26', prefecturesSansGarde: ['Kindia'] });
    expect(v.jours[0]!.gardes[0]).toMatchObject({ pharmacie: 'Pharmacie du Port', telephone: '620000000' });
    expect(v.jours[1]).toMatchObject({ gardes: [], prefecturesSansGarde: ['Conakry', 'Kindia'] });
  });
});
