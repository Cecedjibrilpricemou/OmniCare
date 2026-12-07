// La plateforme en chiffres (decision du 2026-12-07) : ce que chaque nombre
// compte, et qu'il n'y a que des nombres.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { count: jest.fn() },
    structureSante: { count: jest.fn() },
    demandeAgrement: { count: jest.fn() },
    candidatureLivreur: { count: jest.fn() },
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

import { debutDuMois, getChiffresPlateforme } from '../src/services/chiffres-plateforme.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { utilisateur: { count: M }; structureSante: { count: M }; demandeAgrement: { count: M }; candidatureLivreur: { count: M } };
};

type Where = Record<string, unknown> & { role?: { in: string[] }; type?: { in: string[] }; creeLe?: { gte: Date } };
const MAINTENANT = new Date('2026-12-07T15:30:00Z');
const PREMIER = new Date('2026-12-01T00:00:00Z');

/** Un nombre different par requete, pour verifier que chacun va a sa place. */
function repondre(mock: M, total: number, ceMois: number) {
  mock.mockImplementation(({ where }: { where: Where }) => Promise.resolve(where.creeLe ? ceMois : total));
}

beforeEach(() => {
  jest.clearAllMocks();
  repondre(prisma.utilisateur.count, 100, 7);
  repondre(prisma.structureSante.count, 20, 2);
  prisma.demandeAgrement.count.mockResolvedValue(3);
  prisma.candidatureLivreur.count.mockResolvedValue(4);
});

const appelsAvec = (mock: M, champ: 'role' | 'type', valeurs: string[]) =>
  mock.mock.calls.map(([a]: [{ where: Where }]) => a.where).filter((w) => JSON.stringify(w[champ]?.in) === JSON.stringify(valeurs));

describe('la plateforme en chiffres', () => {
  it('le mois commence le 1er a minuit, heure de Conakry', () => {
    expect(debutDuMois(MAINTENANT)).toEqual(PREMIER);
    expect(debutDuMois(new Date('2026-01-01T00:00:00Z'))).toEqual(new Date('2026-01-01T00:00:00Z'));
  });

  it('range chaque genre de personne et de structure a sa place', async () => {
    const c = await getChiffresPlateforme(MAINTENANT);
    expect(Object.keys(c.personnes)).toEqual(['patients', 'praticiens', 'soignants', 'livreurs', 'agentsAssurance']);
    expect(Object.keys(c.structures)).toEqual(['pharmacies', 'cliniques', 'hopitaux', 'centres', 'laboratoires', 'assurances']);
    expect(c.personnes.patients).toEqual({ total: 100, ceMois: 7, enAttente: null });
    expect(c.personnes.livreurs).toEqual({ total: 100, ceMois: 7, enAttente: 4 });
    expect(c.structures.hopitaux).toEqual({ total: 20, ceMois: 2, enAttente: 3 });
  });

  it('une personne compte quand son compte est actif et pas supprime', async () => {
    await getChiffresPlateforme(MAINTENANT);
    const praticiens = appelsAvec(prisma.utilisateur.count, 'role', ['MEDECIN', 'SAGE_FEMME']);
    expect(praticiens).toEqual([
      { role: { in: ['MEDECIN', 'SAGE_FEMME'] }, estActif: true, supprimeLe: null },
      { role: { in: ['MEDECIN', 'SAGE_FEMME'] }, estActif: true, supprimeLe: null, creeLe: { gte: PREMIER } },
    ]);
    expect(appelsAvec(prisma.utilisateur.count, 'role', ['INFIRMIER', 'ASC', 'ASC_SUPERVISOR'])).toHaveLength(2);
    expect(appelsAvec(prisma.utilisateur.count, 'role', ['ASSUREUR'])).toHaveLength(2);
  });

  it('une structure compte agreee et ouverte ; ses demandes non tranchees sont en attente', async () => {
    await getChiffresPlateforme(MAINTENANT);
    const hopitaux = ['CHU', 'HOPITAL_REG', 'HOPITAL_PREF'];
    expect(appelsAvec(prisma.structureSante.count, 'type', hopitaux)).toEqual([
      { type: { in: hopitaux }, estActive: true, supprimeeLe: null },
      { type: { in: hopitaux }, estActive: true, supprimeeLe: null, creeLe: { gte: PREMIER } },
    ]);
    expect(appelsAvec(prisma.demandeAgrement.count, 'type', hopitaux)).toEqual([
      { type: { in: hopitaux }, statut: { in: ['RECUE', 'EN_ANALYSE'] } },
    ]);
    expect(appelsAvec(prisma.structureSante.count, 'type', ['CENTRE', 'POSTE'])).toHaveLength(2);
    expect(prisma.candidatureLivreur.count).toHaveBeenCalledWith({ where: { statut: { in: ['RECUE', 'EN_ANALYSE'] } } });
  });

  it("ne rend que des nombres : ni liste, ni nom", async () => {
    const c = await getChiffresPlateforme(MAINTENANT);
    const feuilles = [...Object.values(c.personnes), ...Object.values(c.structures)].flatMap((l) => Object.values(l));
    for (const v of feuilles) expect(v === null || typeof v === 'number').toBe(true);
  });
});
