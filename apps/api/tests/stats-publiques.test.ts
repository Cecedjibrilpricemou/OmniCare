// Les chiffres de l'accueil (2026-11-30) : seul ce qui existe encore sur la
// plateforme compte. Ni structure supprimee ou desactivee, ni assureur, ni
// compte supprime.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    patientProfile: { count: jest.fn() },
    consultation: { count: jest.fn() },
    ascProfile: { count: jest.fn() },
    structureSante: { count: jest.fn() },
  },
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { patientProfile: { count: M }; consultation: { count: M }; ascProfile: { count: M }; structureSante: { count: M } };
};

import { getPublicStats } from '../src/services/stats.service';

describe('les chiffres de l accueil', () => {
  it('ne comptent que les structures actives, ni supprimees ni assureurs, et les comptes non supprimes', async () => {
    prisma.patientProfile.count.mockResolvedValue(3);
    prisma.consultation.count.mockResolvedValue(0);
    prisma.ascProfile.count.mockResolvedValue(0);
    prisma.structureSante.count.mockResolvedValue(5);

    expect(await getPublicStats()).toEqual({ patients: 3, consultations: 0, asc: 0, structures: 5 });
    expect(prisma.structureSante.count).toHaveBeenCalledWith({
      where: { estActive: true, supprimeeLe: null, type: { not: 'ASSURANCE' } },
    });
    expect(prisma.patientProfile.count).toHaveBeenCalledWith({ where: { utilisateur: { supprimeLe: null } } });
    expect(prisma.ascProfile.count).toHaveBeenCalledWith({ where: { utilisateur: { supprimeLe: null } } });
  });
});
