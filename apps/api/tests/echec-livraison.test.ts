// L'echec d'une livraison (EF-10-08, 2026-12-01).
//
// Ce que ce fichier tient :
//   - seul le livreur de la course signale l'echec, avec un motif ; « autre »
//     se precise ; pharmacie et patient sont prevenus ;
//   - seule la pharmacie de la commande decide : nouvelle tentative (le meme
//     livreur repart, une tentative de plus) ou retour (la commande passe au
//     retrait, le bon de remise ne vaut plus) ;
//   - rien ne se fait depuis un mauvais etat.
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    course: { findUnique: jest.fn(), updateMany: jest.fn() },
    commande: { updateMany: jest.fn() },
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { course: { findUnique: M; updateMany: M }; commande: { updateMany: M }; utilisateur: { findUnique: M; findMany: M }; $transaction: M };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

import { nouvelleTentative, retourALaPharmacie, signalerEchec } from '../src/services/echec-livraison.service';

const LIVREUR = { userId: 'u-liv', role: 'LIVREUR' } as never;
const PHARMACIEN = { userId: 'u-ph', role: 'PHARMACIEN' } as never;

function course(statut: string) {
  return {
    id: 'co-1', numero: 'LV-1', statut, tentatives: 1, idLivreur: 'liv-1', livreur: { idUtilisateur: 'u-liv' },
    commande: {
      id: 'cmd-1', numero: 'CM-1', idPharmacie: 'off-1', statut: 'RETIREE',
      ordonnance: { consultation: { patient: { idUtilisateur: 'u-pat' } } },
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  prisma.course.updateMany.mockResolvedValue({ count: 1 });
  prisma.commande.updateMany.mockResolvedValue({ count: 1 });
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'off-1' });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-ph' }]);
});

describe('le livreur signale un echec', () => {
  it('avec son motif : la course passe en echec, pharmacie et patient prevenus', async () => {
    prisma.course.findUnique.mockResolvedValue(course('EN_COURS'));
    await signalerEchec(LIVREUR, 'co-1', { motif: 'ABSENT' });
    expect(prisma.course.updateMany).toHaveBeenCalledWith({
      where: { id: 'co-1', statut: 'EN_COURS' },
      data: expect.objectContaining({ statut: 'ECHEC_LIVRAISON', motifEchec: 'ABSENT', detailEchec: null }),
    });
    const prevenus = notifierSansBloquer.mock.calls.map(([n]) => (n as { idUtilisateur: string; type: string }));
    expect(prevenus.map((n) => n.idUtilisateur)).toEqual(['u-ph', 'u-pat']);
    expect(prevenus.every((n) => n.type === 'LIVRAISON_ECHEC')).toBe(true);
  });

  it('« autre » se precise ; un autre livreur ne peut pas ; pas hors livraison', async () => {
    await expect(signalerEchec(LIVREUR, 'co-1', { motif: 'AUTRE' })).rejects.toBeInstanceOf(ValidationError);
    prisma.course.findUnique.mockResolvedValue(course('EN_COURS'));
    await expect(signalerEchec({ userId: 'autre', role: 'LIVREUR' } as never, 'co-1', { motif: 'ABSENT' })).rejects.toBeInstanceOf(ForbiddenError);
    prisma.course.findUnique.mockResolvedValue(course('ATTRIBUEE'));
    await expect(signalerEchec(LIVREUR, 'co-1', { motif: 'ABSENT' })).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.course.updateMany).not.toHaveBeenCalled();
  });
});

describe('la pharmacie decide', () => {
  it('nouvelle tentative : le meme livreur repart, une tentative de plus', async () => {
    prisma.course.findUnique.mockResolvedValue(course('ECHEC_LIVRAISON'));
    const r = await nouvelleTentative(PHARMACIEN, 'co-1');
    expect(prisma.course.updateMany).toHaveBeenCalledWith({
      where: { id: 'co-1', statut: 'ECHEC_LIVRAISON' }, data: { statut: 'EN_COURS', tentatives: { increment: 1 } },
    });
    expect(r.tentatives).toBe(2);
  });

  it('retour : la commande passe au retrait a la pharmacie, le bon de remise ne vaut plus', async () => {
    prisma.course.findUnique.mockResolvedValue(course('ECHEC_LIVRAISON'));
    await retourALaPharmacie(PHARMACIEN, 'co-1');
    expect(prisma.course.updateMany).toHaveBeenCalledWith({
      where: { id: 'co-1', statut: 'ECHEC_LIVRAISON' },
      data: expect.objectContaining({ statut: 'RETOURNEE', jetonRemiseHash: null, codeRemiseHash: null }),
    });
    expect(prisma.commande.updateMany).toHaveBeenCalledWith({
      where: { id: 'cmd-1', statut: 'RETIREE' }, data: { statut: 'PRETE_POUR_RETRAIT', modeRemise: 'RETRAIT_PHARMACIE' },
    });
  });

  it('pas une autre pharmacie, et pas sans echec signale', async () => {
    prisma.course.findUnique.mockResolvedValue(course('ECHEC_LIVRAISON'));
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ idStructure: 'off-2' });
    await expect(retourALaPharmacie(PHARMACIEN, 'co-1')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.course.findUnique.mockResolvedValue(course('EN_COURS'));
    await expect(retourALaPharmacie(PHARMACIEN, 'co-1')).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.commande.updateMany).not.toHaveBeenCalled();
  });
});
