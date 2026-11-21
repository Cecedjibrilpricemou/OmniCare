// La relance des envois en echec, et le renvoi a la main (P9).
//
// Ce que ce fichier tient :
//   - un message reserve par un autre serveur n'est pas envoye deux fois ;
//   - un message reparti perd son contenu ;
//   - un nouvel echec suit le calendrier, jusqu'a l'abandon ;
//   - un message sensible, ou deja parti, ne se renvoie pas ;
//   - l'apercu d'un courriel est son sujet, jamais son HTML.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    envoiSortant: {
      findMany: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(), update: jest.fn(), count: jest.fn(), groupBy: jest.fn(), deleteMany: jest.fn(),
    },
  },
}));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));
jest.mock('../src/services/courriel.service', () => ({ expedierCourriel: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ expedierSms: jest.fn() }));

import { listerEnvois, purgerEnvois, relancerEnvois, renvoyer, versVue } from '../src/services/relance-envois.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { envoiSortant: Record<string, M> } };
const { expedierCourriel } = jest.requireMock('../src/services/courriel.service') as { expedierCourriel: M };
const { expedierSms } = jest.requireMock('../src/services/notification.service') as { expedierSms: M };
const db = prisma.envoiSortant;

const T0 = new Date('2026-11-22T10:00:00Z');

const envoi = (o: Record<string, unknown> = {}) => ({
  id: 'ev-1', canal: 'SMS', destinataire: '620000001', sujet: null, contenu: 'KENEYA: rendez-vous demain.',
  sensible: false, statut: 'ECHEC', tentatives: 1, derniereErreur: 'panne', prochaineTentativeLe: new Date(T0.getTime() - 1000),
  envoyeLe: null, creeLe: new Date('2026-11-22T09:59:00Z'), ...o,
});

/** Les donnees du dernier `update`. */
const dernierUpdate = () => db['update']!.mock.calls.at(-1)![0].data as Record<string, unknown>;

beforeEach(() => {
  jest.clearAllMocks();
  db['updateMany']!.mockResolvedValue({ count: 1 });
  db['update']!.mockResolvedValue({});
  expedierSms.mockResolvedValue({});
  expedierCourriel.mockResolvedValue(undefined);
});

describe('relancerEnvois', () => {
  it("ne cherche que les echecs dont l'heure est venue et qui ont encore un contenu", async () => {
    db['findMany']!.mockResolvedValue([]);
    await relancerEnvois(T0);
    expect(db['findMany']).toHaveBeenCalledWith(expect.objectContaining({
      where: { statut: 'ECHEC', prochaineTentativeLe: { lte: T0 }, contenu: { not: null } },
    }));
  });

  it('un message reparti est marque envoye, et son contenu efface', async () => {
    db['findMany']!.mockResolvedValue([envoi()]);
    const r = await relancerEnvois(T0);
    expect(expedierSms).toHaveBeenCalledWith('620000001', 'KENEYA: rendez-vous demain.');
    expect(r).toEqual({ partis: 1, echecs: 0 });
    expect(dernierUpdate()).toEqual(expect.objectContaining({ statut: 'ENVOYE', contenu: null, tentatives: 2, prochaineTentativeLe: null }));
  });

  it("un message deja reserve par un autre serveur n'est pas envoye une seconde fois", async () => {
    db['findMany']!.mockResolvedValue([envoi()]);
    db['updateMany']!.mockResolvedValue({ count: 0 });
    const r = await relancerEnvois(T0);
    expect(expedierSms).not.toHaveBeenCalled();
    expect(r).toEqual({ partis: 0, echecs: 0 });
  });

  it('un deuxieme echec reprogramme dans 10 minutes', async () => {
    db['findMany']!.mockResolvedValue([envoi({ tentatives: 1 })]);
    expedierSms.mockRejectedValue(new Error('operateur'));
    const avant = Date.now();
    const r = await relancerEnvois(T0);
    expect(r).toEqual({ partis: 0, echecs: 1 });
    const d = dernierUpdate();
    expect(d).toEqual(expect.objectContaining({ statut: 'ECHEC', tentatives: 2, derniereErreur: 'operateur' }));
    const ecart = (d['prochaineTentativeLe'] as Date).getTime() - avant;
    expect(ecart).toBeGreaterThanOrEqual(10 * 60_000);
    expect(ecart).toBeLessThan(10 * 60_000 + 1000);
  });

  it('le quatrieme echec abandonne le message', async () => {
    db['findMany']!.mockResolvedValue([envoi({ tentatives: 3 })]);
    expedierSms.mockRejectedValue(new Error('operateur'));
    await relancerEnvois(T0);
    expect(dernierUpdate()).toEqual(expect.objectContaining({ statut: 'ABANDONNE', tentatives: 4, prochaineTentativeLe: null }));
  });

  it('un courriel repart avec son sujet et son contenu', async () => {
    db['findMany']!.mockResolvedValue([envoi({ canal: 'EMAIL', destinataire: 'awa@exemple.gn', sujet: 'Dossier D-12', contenu: '<p>x</p>' })]);
    await relancerEnvois(T0);
    expect(expedierCourriel).toHaveBeenCalledWith({ destinataire: 'awa@exemple.gn', sujet: 'Dossier D-12', html: '<p>x</p>' });
  });
});

describe('renvoyer (a la main)', () => {
  it("refuse un message sensible : il n'est pas conserve, il se redemande", async () => {
    db['findUnique']!.mockResolvedValue(envoi({ sensible: true, contenu: null, statut: 'ABANDONNE' }));
    await expect(renvoyer('ev-1')).rejects.toMatchObject({ statusCode: 409 });
    expect(expedierSms).not.toHaveBeenCalled();
  });

  it('refuse un message deja parti', async () => {
    db['findUnique']!.mockResolvedValue(envoi({ statut: 'ENVOYE', contenu: null }));
    await expect(renvoyer('ev-1')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('un message inconnu : 404', async () => {
    db['findUnique']!.mockResolvedValue(null);
    await expect(renvoyer('ev-x')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('un message abandonne peut repartir', async () => {
    db['findUnique']!.mockResolvedValue(envoi({ statut: 'ABANDONNE', tentatives: 4, prochaineTentativeLe: null }));
    db['findUniqueOrThrow']!.mockResolvedValue(envoi({ statut: 'ENVOYE', contenu: null, tentatives: 5 }));
    const vue = await renvoyer('ev-1');
    expect(dernierUpdate()).toEqual(expect.objectContaining({ statut: 'ENVOYE', contenu: null }));
    expect(vue.statut).toBe('ENVOYE');
  });

  it("un renvoi rate d'un message abandonne le laisse abandonne, et le dit", async () => {
    db['findUnique']!.mockResolvedValue(envoi({ statut: 'ABANDONNE', tentatives: 4, prochaineTentativeLe: null }));
    expedierSms.mockRejectedValue(new Error('operateur'));
    await expect(renvoyer('ev-1')).rejects.toMatchObject({ statusCode: 502 });
    expect(dernierUpdate()).toEqual(expect.objectContaining({ statut: 'ABANDONNE', tentatives: 5, prochaineTentativeLe: null }));
  });
});

describe("ce que l'administration voit", () => {
  it("l'apercu d'un courriel est son sujet, jamais son HTML", () => {
    const vue = versVue(envoi({ canal: 'EMAIL', sujet: 'Dossier D-12', contenu: '<p>motif du refus</p>' }) as never);
    expect(vue.apercu).toBe('Dossier D-12');
    expect(JSON.stringify(vue)).not.toContain('motif du refus');
    expect(vue.renvoyable).toBe(true);
  });

  it('un message sans contenu, ou deja parti, ne se renvoie pas', () => {
    expect(versVue(envoi({ contenu: null, sensible: true }) as never).renvoyable).toBe(false);
    expect(versVue(envoi({ statut: 'ENVOYE' }) as never).renvoyable).toBe(false);
  });

  it('la liste porte les compteurs des 7 derniers jours', async () => {
    db['findMany']!.mockResolvedValue([envoi()]);
    db['count']!.mockResolvedValue(1);
    db['groupBy']!.mockResolvedValue([{ statut: 'ECHEC', _count: { _all: 3 } }, { statut: 'ENVOYE', _count: { _all: 40 } }]);
    const page = await listerEnvois({ statut: 'ECHEC' }, T0);
    expect(page.compteurs).toEqual({ ENVOYE: 40, ECHEC: 3, ABANDONNE: 0 });
    expect(page.meta).toEqual({ total: 1, page: 1, limit: 50, totalPages: 1 });
    expect(db['findMany']).toHaveBeenCalledWith(expect.objectContaining({ where: { statut: 'ECHEC' } }));
    const depuis = db['groupBy']!.mock.calls[0][0].where.creeLe.gte as Date;
    expect(T0.getTime() - depuis.getTime()).toBe(7 * 24 * 60 * 60_000);
  });

  it('la purge oublie ce qui a plus de 90 jours', async () => {
    db['deleteMany']!.mockResolvedValue({ count: 12 });
    expect(await purgerEnvois(T0)).toEqual({ supprimes: 12 });
    const avant = db['deleteMany']!.mock.calls[0][0].where.creeLe.lt as Date;
    expect(T0.getTime() - avant.getTime()).toBe(90 * 24 * 60 * 60_000);
  });
});
