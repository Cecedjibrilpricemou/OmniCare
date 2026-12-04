// L'argent des cliniques, lot 6b : le plan des lits (2026-12-04).
//
// Ce que ce fichier tient :
//   - le personnel voit les chambres ouvertes de SON etablissement, rangees
//     par service, et les lits actifs ;
//   - seuls l'administrateur et l'accueil voient le prix d'une nuit ;
//   - l'accueil et les infirmiers font le menage ; le medecin regarde ;
//   - un lit hors service ne se touche pas ici.
import { ConflictError, ForbiddenError, NotFoundError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn() },
    chambre: { findMany: jest.fn() },
    lit: { findFirst: jest.fn(), updateMany: jest.fn() },
  };
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };

import { changerEtatLit, planDesLits } from '../src/services/plan-lits.service';

const qui = (role: string) => ({ userId: 'u-1', role, sessionId: 's' }) as never;
const DEPUIS = new Date('2026-12-04T08:00:00Z');
const CHAMBRES = [
  {
    id: 'ch-7', numero: '7', genre: 'MIXTE', service: null, categorie: { nom: 'Commune', prixNuitGnf: 50000 },
    lits: [{ id: 'l-7a', lettre: 'A', etat: 'LIBRE', motifHorsService: null, etatModifieLe: DEPUIS, mouvements: [] }],
  },
  {
    id: 'ch-101', numero: '101', genre: 'FEMMES', service: { id: 'svc-1', nom: 'Maternite' }, categorie: { nom: 'VIP', prixNuitGnf: 300000 },
    lits: [
      { id: 'l-a', lettre: 'A', etat: 'A_NETTOYER', motifHorsService: null, etatModifieLe: DEPUIS, mouvements: [] },
      { id: 'l-b', lettre: 'B', etat: 'HORS_SERVICE', motifHorsService: 'sommier casse', etatModifieLe: DEPUIS, mouvements: [] },
    ],
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1' });
  prisma.chambre.findMany.mockResolvedValue(CHAMBRES);
  prisma.lit.findFirst.mockResolvedValue({ id: 'l-a', etat: 'A_NETTOYER', mouvements: [] });
  prisma.lit.updateMany.mockResolvedValue({ count: 1 });
});

describe('le plan des lits', () => {
  it('les chambres ouvertes de son etablissement, par service, sans service a la fin', async () => {
    const plan = await planDesLits(qui('AGENT_ACCUEIL'));
    expect(prisma.chambre.findMany.mock.calls[0][0].where).toEqual({ idStructure: 'cl-1', actif: true });
    expect(plan.services.map((s) => s.nom)).toEqual(['Maternite', null]);
    expect(plan.services[0]!.chambres[0]!.lits.map((l) => l.code)).toEqual(['101-A', '101-B']);
    expect(plan.compteurs).toEqual({ total: 3, LIBRE: 1, A_NETTOYER: 1, HORS_SERVICE: 1, OCCUPE: 0 });
    expect(plan.services[0]!.chambres[0]!.lits[1]!.motifHorsService).toBe('sommier casse');
  });

  it('le prix pour l accueil et l administrateur, jamais pour les soignants', async () => {
    expect((await planDesLits(qui('AGENT_ACCUEIL'))).services[0]!.chambres[0]!.prixNuitGnf).toBe(300000);
    expect((await planDesLits(qui('ADMIN_STRUCTURE'))).voitPrix).toBe(true);
    for (const role of ['MEDECIN', 'SAGE_FEMME', 'INFIRMIER']) {
      const plan = await planDesLits(qui(role));
      expect(plan.voitPrix).toBe(false);
      expect(plan.services.flatMap((s) => s.chambres).every((c) => c.prixNuitGnf === null)).toBe(true);
    }
  });

  it('le medecin regarde ; l accueil et l infirmier font le menage', async () => {
    expect((await planDesLits(qui('MEDECIN'))).peutChangerEtat).toBe(false);
    expect((await planDesLits(qui('INFIRMIER'))).peutChangerEtat).toBe(true);
  });

  it('ni un patient, ni un caissier', async () => {
    await expect(planDesLits(qui('PATIENT'))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(planDesLits(qui('CAISSIER'))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('le menage', () => {
  it('a nettoyer, puis libre ; trace de qui et quand', async () => {
    await changerEtatLit(qui('INFIRMIER'), 'l-a', { etat: 'LIBRE' });
    expect(prisma.lit.findFirst).toHaveBeenCalledWith({
      where: { id: 'l-a', actif: true, chambre: { idStructure: 'cl-1', actif: true } }, select: { id: true, etat: true, mouvements: { where: { fin: null }, select: { id: true } } },
    });
    expect(prisma.lit.updateMany).toHaveBeenCalledWith({
      where: { id: 'l-a', etat: 'A_NETTOYER' },
      data: { etat: 'LIBRE', etatModifieLe: expect.any(Date), idEtatModifiePar: 'u-1' },
    });
  });

  it('le medecin ne change rien', async () => {
    await expect(changerEtatLit(qui('MEDECIN'), 'l-a', { etat: 'LIBRE' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.lit.updateMany).not.toHaveBeenCalled();
  });

  it('un lit hors service ne se touche pas ici', async () => {
    prisma.lit.findFirst.mockResolvedValueOnce({ id: 'l-b', etat: 'HORS_SERVICE', mouvements: [] });
    await expect(changerEtatLit(qui('AGENT_ACCUEIL'), 'l-b', { etat: 'LIBRE' })).rejects.toThrow(/hors service/);
  });

  it('pas le lit d un autre etablissement ; un lit qui change entre-temps', async () => {
    prisma.lit.findFirst.mockResolvedValueOnce(null);
    await expect(changerEtatLit(qui('AGENT_ACCUEIL'), 'l-x', { etat: 'LIBRE' })).rejects.toBeInstanceOf(NotFoundError);
    prisma.lit.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(changerEtatLit(qui('AGENT_ACCUEIL'), 'l-a', { etat: 'LIBRE' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('deja dans cet etat : rien a ecrire', async () => {
    await changerEtatLit(qui('AGENT_ACCUEIL'), 'l-a', { etat: 'A_NETTOYER' });
    expect(prisma.lit.updateMany).not.toHaveBeenCalled();
  });
});

describe('lot M-b : le perimetre du metier', () => {
  it('seulement les chambres de ses services, pour voir comme pour le menage', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1', metier: { id: 'm-1', nom: 'Major maternite', permissions: ['LITS_VOIR', 'LITS_MENAGE'], idServices: ['svc-1'] } });
    await planDesLits(qui('INFIRMIER'));
    expect(prisma.chambre.findMany.mock.calls[0][0].where).toEqual({ idStructure: 'cl-1', actif: true, idService: { in: ['svc-1'] } });
    await changerEtatLit(qui('INFIRMIER'), 'l-a', { etat: 'LIBRE' });
    expect(prisma.lit.findFirst.mock.calls[0][0].where).toEqual({ id: 'l-a', actif: true, chambre: { idStructure: 'cl-1', actif: true, idService: { in: ['svc-1'] } } });
  });
});

describe('lot 7 : le lit occupe', () => {
  it('compte comme occupe, avec le nom du patient et jamais son motif', async () => {
    prisma.chambre.findMany.mockResolvedValue([{
      id: 'ch-1', numero: '101', genre: 'MIXTE', service: null, categorie: { nom: 'VIP', prixNuitGnf: 300000 },
      lits: [{ id: 'l-a', lettre: 'A', etat: 'LIBRE', motifHorsService: null, etatModifieLe: DEPUIS,
        mouvements: [{ debut: DEPUIS, sejour: { id: 'ho-1', patient: { utilisateur: { prenom: 'Moussa', nom: 'Camara' } } } }] }],
    }]);
    const plan = await planDesLits(qui('MEDECIN'));
    expect(plan.compteurs).toEqual({ total: 1, LIBRE: 0, A_NETTOYER: 0, HORS_SERVICE: 0, OCCUPE: 1 });
    expect(plan.services[0]!.chambres[0]!.lits[0]!.occupant).toEqual({ idSejour: 'ho-1', patient: 'Moussa Camara', depuis: DEPUIS.toISOString() });
  });

  it('un lit occupe ne se nettoie pas : il se libere a la sortie', async () => {
    prisma.lit.findFirst.mockResolvedValueOnce({ id: 'l-a', etat: 'LIBRE', mouvements: [{ id: 'mv-1' }] });
    await expect(changerEtatLit(qui('INFIRMIER'), 'l-a', { etat: 'A_NETTOYER' })).rejects.toThrow(/occupe/);
  });
});
