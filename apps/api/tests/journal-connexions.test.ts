// Les connexions du personnel d'un etablissement (lot B des parametres, 2026-12-15).
import { journalConnexionsEtablissement } from '../src/services/journal-connexions.service';
import { ForbiddenError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn() },
    evenementConnexion: { findMany: jest.fn(), count: jest.fn() },
  },
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { utilisateur: { findUnique: M }; evenementConnexion: { findMany: M; count: M } };
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.evenementConnexion.findMany.mockResolvedValue([{ id: 'e-1' }]);
  prisma.evenementConnexion.count.mockResolvedValue(51);
});

describe('le journal des connexions de l etablissement', () => {
  it('le responsable lit celles de son etablissement, et d aucun autre', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'st-1' });
    const r = await journalConnexionsEtablissement('adm-1', 2, 25);
    const appel = prisma.evenementConnexion.findMany.mock.calls[0][0];
    expect(appel.where).toEqual({ idStructure: 'st-1' });
    expect(appel.skip).toBe(25);
    expect(appel.take).toBe(25);
    expect(appel.orderBy).toEqual({ creeLe: 'desc' });
    expect(prisma.evenementConnexion.count).toHaveBeenCalledWith({ where: { idStructure: 'st-1' } });
    expect(r).toEqual({ items: [{ id: 'e-1' }], total: 51, page: 2, limit: 25, totalPages: 3 });
  });

  it('jamais l identifiant tape ni le mot de passe : seulement qui, quand, d ou', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'st-1' });
    await journalConnexionsEtablissement('adm-1');
    const select = prisma.evenementConnexion.findMany.mock.calls[0][0].select;
    expect(Object.keys(select).sort()).toEqual(['creeLe', 'id', 'ipAdresse', 'type', 'userAgent', 'utilisateur']);
  });

  it('une taille de page hors bornes est ramenee entre 1 et 100', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'st-1' });
    await journalConnexionsEtablissement('adm-1', -3, 5000);
    const appel = prisma.evenementConnexion.findMany.mock.calls[0][0];
    expect(appel.take).toBe(100);
    expect(appel.skip).toBe(0);
  });

  it('un autre compte est refuse', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'AGENT_ACCUEIL', idStructure: 'st-1' });
    await expect(journalConnexionsEtablissement('ag-1')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: null });
    await expect(journalConnexionsEtablissement('adm-2')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.evenementConnexion.findMany).not.toHaveBeenCalled();
  });
});
