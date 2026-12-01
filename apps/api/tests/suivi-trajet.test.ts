// Le suivi du trajet sur la carte (EF-10-10, 2026-12-02).
//
// Ce que ce fichier tient :
//   - seul le livreur de la course envoie sa position, et seulement pendant
//     la livraison ;
//   - seul le patient de la commande la lit ; une position de plus de dix
//     minutes, ou hors livraison, n'est pas montree.
import { ConflictError, ForbiddenError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = { course: { findUnique: jest.fn(), updateMany: jest.fn() } };
  return { prisma };
});
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../src/utils/coordonnees', () => ({
  lirePosition: (t: string | null) => (t ? { latitude: 9.64, longitude: -13.58 } : null),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { course: { findUnique: M; updateMany: M } } };

import { envoyerPosition, suiviDeLaCourse } from '../src/services/suivi-trajet.service';

const LIVREUR = { userId: 'u-liv', role: 'LIVREUR' } as never;
const PATIENT = { userId: 'u-pat', role: 'PATIENT' } as never;
const MAINTENANT = new Date('2026-12-02T10:00:00.000Z');

beforeEach(() => {
  jest.clearAllMocks();
  prisma.course.updateMany.mockResolvedValue({ count: 1 });
});

describe('le livreur envoie sa position', () => {
  it('pendant la livraison : la derniere position remplace la precedente', async () => {
    prisma.course.findUnique.mockResolvedValue({ statut: 'EN_COURS', livreur: { idUtilisateur: 'u-liv' } });
    await envoyerPosition(LIVREUR, 'co-1', { latitude: 9.6, longitude: -13.6 });
    expect(prisma.course.updateMany).toHaveBeenCalledWith({
      where: { id: 'co-1', statut: 'EN_COURS' },
      data: expect.objectContaining({ positionLivreurLat: 9.6, positionLivreurLng: -13.6 }),
    });
  });

  it('pas un autre livreur, pas hors livraison', async () => {
    prisma.course.findUnique.mockResolvedValue({ statut: 'EN_COURS', livreur: { idUtilisateur: 'autre' } });
    await expect(envoyerPosition(LIVREUR, 'co-1', { latitude: 9.6, longitude: -13.6 })).rejects.toBeInstanceOf(ForbiddenError);
    prisma.course.findUnique.mockResolvedValue({ statut: 'LIVREE', livreur: { idUtilisateur: 'u-liv' } });
    await expect(envoyerPosition(LIVREUR, 'co-1', { latitude: 9.6, longitude: -13.6 })).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.course.updateMany).not.toHaveBeenCalled();
  });
});

function course(etat: Record<string, unknown> = {}) {
  return {
    id: 'co-1', statut: 'EN_COURS',
    positionLivreurLat: 9.6, positionLivreurLng: -13.6, positionLivreurLe: new Date('2026-12-02T09:58:00.000Z'),
    livreur: { utilisateur: { prenom: 'Ibrahima' } },
    commande: {
      livraisonSouhaiteeA: new Date('2026-12-02T10:15:00.000Z'),
      pharmacie: { nom: 'Pharmacie Kipé', latitude: 9.62, longitude: -13.62 },
      ordonnance: { consultation: { patient: { idUtilisateur: 'u-pat', position: 'chiffre' } } },
    },
    ...etat,
  };
}

describe('le patient suit sa livraison', () => {
  it('voit le livreur, la pharmacie et son adresse', async () => {
    prisma.course.findUnique.mockResolvedValue(course());
    const vue = await suiviDeLaCourse(PATIENT, 'co-1', MAINTENANT);
    expect(vue).toEqual({
      idCourse: 'co-1', statut: 'EN_COURS', livreur: { prenom: 'Ibrahima' },
      position: { latitude: 9.6, longitude: -13.6, le: '2026-12-02T09:58:00.000Z' },
      pharmacie: { nom: 'Pharmacie Kipé', latitude: 9.62, longitude: -13.62 },
      destination: { latitude: 9.64, longitude: -13.58 },
      livraisonSouhaiteeA: '2026-12-02T10:15:00.000Z',
    });
  });

  it('une position de plus de dix minutes, ou hors livraison, n est pas montree', async () => {
    prisma.course.findUnique.mockResolvedValue(course({ positionLivreurLe: new Date('2026-12-02T09:49:00.000Z') }));
    expect((await suiviDeLaCourse(PATIENT, 'co-1', MAINTENANT)).position).toBeNull();
    prisma.course.findUnique.mockResolvedValue(course({ statut: 'ATTRIBUEE' }));
    expect((await suiviDeLaCourse(PATIENT, 'co-1', MAINTENANT)).position).toBeNull();
  });

  it('un autre patient ne voit rien', async () => {
    prisma.course.findUnique.mockResolvedValue(course());
    await expect(suiviDeLaCourse({ userId: 'autre', role: 'PATIENT' } as never, 'co-1', MAINTENANT)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
