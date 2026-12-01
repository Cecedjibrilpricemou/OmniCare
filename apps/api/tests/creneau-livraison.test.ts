// L'heure de livraison choisie par le patient (EF-10-09, 2026-12-02).
//
// Ce que ce fichier tient :
//   - une heure precise, par quart d'heure, entre 7 h 00 et 21 h 00, au moins
//     une heure plus tard, au plus sept jours ;
//   - la livraison exige l'heure, le retrait l'efface ;
//   - le patient la change tant que le colis n'est pas parti, et la pharmacie
//     comme le livreur deja choisi sont prevenus.
import { ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    commande: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    utilisateur: { findMany: jest.fn() },
    parametres: { findUnique: jest.fn() },
  };
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({
  getValeursParametres: jest.fn(async () => ({ pharmacie: { categoriesExigeantOrdonnance: [] } })),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { commande: { findUnique: M; update: M; updateMany: M }; utilisateur: { findMany: M } };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

import { verifierHeureLivraison } from '../src/services/creneau-livraison';
import * as commandes from '../src/services/commande.service';

const PATIENT = { userId: 'u-pat', role: 'PATIENT' } as never;
// Le 2 decembre 2026, 7 h 30 a Conakry (UTC).
const MAINTENANT = new Date('2026-12-02T07:30:00.000Z');

describe('les regles de l heure', () => {
  it('accepte 8 h 45 et 10 h 00', () => {
    expect(verifierHeureLivraison('2026-12-02T08:45:00.000Z', MAINTENANT).toISOString()).toBe('2026-12-02T08:45:00.000Z');
    expect(verifierHeureLivraison('2026-12-02T10:00:00Z', MAINTENANT).toISOString()).toBe('2026-12-02T10:00:00.000Z');
  });

  it.each([
    ['sans heure', undefined, /Choisissez/],
    ['hors quart d heure', '2026-12-02T08:50:00.000Z', /quart d heure/],
    ['avant 7 h', '2026-12-03T06:45:00.000Z', /entre 07:00 et 21:00/],
    ['apres 21 h', '2026-12-02T21:15:00.000Z', /entre 07:00 et 21:00/],
    ['moins d une heure', '2026-12-02T08:15:00.000Z', /au moins une heure/],
    ['plus de sept jours', '2026-12-10T10:00:00.000Z', /7 jours/],
  ])('refuse %s', (_cas, valeur, message) => {
    expect(() => verifierHeureLivraison(valeur, MAINTENANT)).toThrow(message);
    expect(() => verifierHeureLivraison(valeur, MAINTENANT)).toThrow(ValidationError);
  });

  it('21 h 00 pile est la derniere heure', () => {
    expect(() => verifierHeureLivraison('2026-12-02T21:00:00.000Z', MAINTENANT)).not.toThrow();
  });
});

function commandeChoix() {
  return {
    id: 'cmd-1', statut: 'PRISE_EN_CHARGE', lignesOrdonnance: [],
    ordonnance: { lignes: [], consultation: { patient: { idUtilisateur: 'u-pat' } } },
  };
}

describe('le choix du mode', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: MAINTENANT, doNotFake: ['nextTick', 'setImmediate'] });
  });
  afterEach(() => jest.useRealTimers());

  it('la livraison exige l heure, et l enregistre', async () => {
    prisma.commande.findUnique.mockResolvedValue(commandeChoix());
    await expect(commandes.choisirModeRemise(PATIENT, 'cmd-1', 'LIVRAISON' as never)).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.commande.update).not.toHaveBeenCalled();

    await commandes.choisirModeRemise(PATIENT, 'cmd-1', 'LIVRAISON' as never, '2026-12-02T10:00:00.000Z').catch(() => undefined);
    expect(prisma.commande.update).toHaveBeenCalledWith({
      where: { id: 'cmd-1' }, data: { modeRemise: 'LIVRAISON', livraisonSouhaiteeA: new Date('2026-12-02T10:00:00.000Z') },
    });
  });

  it('le retrait n a pas d heure', async () => {
    prisma.commande.findUnique.mockResolvedValue(commandeChoix());
    await commandes.choisirModeRemise(PATIENT, 'cmd-1', 'RETRAIT_PHARMACIE' as never, '2026-12-02T10:00:00.000Z').catch(() => undefined);
    expect(prisma.commande.update).toHaveBeenCalledWith({
      where: { id: 'cmd-1' }, data: { modeRemise: 'RETRAIT_PHARMACIE', livraisonSouhaiteeA: null },
    });
  });
});

function commandeLivree(etat: Record<string, unknown> = {}) {
  return {
    statut: 'PAYEE', modeRemise: 'LIVRAISON', numero: 'CM-1',
    ordonnance: { consultation: { patient: { idUtilisateur: 'u-pat' } } },
    courses: [],
    ...etat,
  };
}

describe('changer l heure', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: MAINTENANT, doNotFake: ['nextTick', 'setImmediate'] });
    prisma.commande.updateMany.mockResolvedValue({ count: 1 });
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-ph' }]);
  });
  afterEach(() => jest.useRealTimers());

  it('enregistre la nouvelle heure ; pharmacie et livreur choisi sont prevenus', async () => {
    prisma.commande.findUnique
      .mockResolvedValueOnce(commandeLivree({ courses: [{ id: 'co-1', livreur: { idUtilisateur: 'u-liv' } }] }))
      .mockResolvedValueOnce({ idPharmacie: 'off-1' });
    await commandes.changerHeureLivraison(PATIENT, 'cmd-1', '2026-12-03T08:45:00.000Z').catch(() => undefined);

    expect(prisma.commande.updateMany).toHaveBeenCalledWith({
      where: { id: 'cmd-1', statut: 'PAYEE' }, data: { livraisonSouhaiteeA: new Date('2026-12-03T08:45:00.000Z') },
    });
    const prevenus = notifierSansBloquer.mock.calls.map(([n]) => n as { idUtilisateur: string; contenu: string });
    expect(prevenus.map((n) => n.idUtilisateur)).toEqual(['u-ph', 'u-liv']);
    expect(prevenus[0].contenu).toContain('03/12/2026 a 08 h 45');
  });

  it('pas un autre patient, pas un retrait, pas un colis deja parti', async () => {
    prisma.commande.findUnique.mockResolvedValueOnce(commandeLivree({ ordonnance: { consultation: { patient: { idUtilisateur: 'autre' } } } }));
    await expect(commandes.changerHeureLivraison(PATIENT, 'cmd-1', '2026-12-03T08:45:00.000Z')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.commande.findUnique.mockResolvedValueOnce(commandeLivree({ modeRemise: 'RETRAIT_PHARMACIE' }));
    await expect(commandes.changerHeureLivraison(PATIENT, 'cmd-1', '2026-12-03T08:45:00.000Z')).rejects.toBeInstanceOf(ValidationError);
    prisma.commande.findUnique.mockResolvedValueOnce(commandeLivree({ statut: 'RETIREE' }));
    await expect(commandes.changerHeureLivraison(PATIENT, 'cmd-1', '2026-12-03T08:45:00.000Z')).rejects.toThrow(/deja parti/);
    expect(prisma.commande.updateMany).not.toHaveBeenCalled();
  });
});
