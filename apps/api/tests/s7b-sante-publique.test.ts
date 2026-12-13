// S7b : la sante publique, lue par la surveillance de disponibilite.
//
// Le defaut qui a mene ici : `/health` n'est pas joignable de l'exterieur
// (nginx ne relaie que `/api/`). Une sonde posee sur `https://<site>/health`
// recevait la page d'accueil, avec un 200, et aurait dit « en ligne » avec
// l'API arretee.
import express from 'express';
import type { AddressInfo } from 'net';
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../src/config/prisma', () => ({ prisma: { $queryRaw: jest.fn() } }));
jest.mock('../src/config/redis', () => ({ getRedis: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { $queryRaw: M } };
const { getRedis } = jest.requireMock('../src/config/redis') as { getRedis: M };

import { toutVaBien, verifierDependances } from '../src/services/sante.service';
import santeRoutes from '../src/routes/sante.routes';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

let redis: { ping: M } | null;

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
  redis = { ping: jest.fn().mockResolvedValue('PONG') };
  getRedis.mockImplementation(() => redis);
});

describe('verifierDependances', () => {
  it('tout va bien quand la base et Redis repondent', async () => {
    const etats = await verifierDependances();
    expect(etats).toEqual({ postgres: 'ok', redis: 'ok' });
    expect(toutVaBien(etats)).toBe(true);
  });

  it('la base en panne', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('connexion refusee'));
    const etats = await verifierDependances();
    expect(etats['postgres']).toBe('error');
    expect(toutVaBien(etats)).toBe(false);
  });

  it('Redis en panne', async () => {
    redis!.ping.mockRejectedValue(new Error('ECONNREFUSED'));
    const etats = await verifierDependances();
    expect(etats).toEqual({ postgres: 'ok', redis: 'error' });
    expect(toutVaBien(etats)).toBe(false);
  });

  it('sans Redis configure, seule la base compte', async () => {
    redis = null;
    expect(await verifierDependances()).toEqual({ postgres: 'ok' });
  });

  // Une base figee ne doit pas faire attendre la sonde jusqu'a son propre
  // delai : l'alerte partirait plus tard.
  it('une base qui ne repond pas a temps est en panne', async () => {
    prisma.$queryRaw.mockReturnValue(new Promise(() => undefined));
    const etats = await verifierDependances(20);
    expect(etats['postgres']).toBe('error');
  });
});

describe('GET /api/v1/sante', () => {
  let base: string;
  let fermer: () => Promise<void>;

  beforeAll(async () => {
    const app = express();
    app.use('/api/v1/sante', santeRoutes);
    const serveur = app.listen(0);
    await new Promise<void>((ok) => serveur.once('listening', () => ok()));
    base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/api/v1/sante`;
    fermer = () => new Promise((ok) => serveur.close(() => ok()));
  });

  afterAll(() => fermer());

  it('200 et « ok » quand tout va bien', async () => {
    const r = await fetch(base);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ statut: 'ok' });
  });

  it('503 et « indisponible » quand une dependance est en panne', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('connexion refusee'));
    const r = await fetch(base);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ statut: 'indisponible' });
  });

  // Ouverte a tous : elle ne dit ni la version, ni l'environnement, ni
  // quel composant est tombe.
  it('ne dit rien d autre que son statut', async () => {
    redis!.ping.mockRejectedValue(new Error('ECONNREFUSED'));
    const corps = JSON.stringify(await (await fetch(base)).json());
    expect(corps).not.toMatch(/redis|postgres|version|environment|production/i);
  });

  it('repond aussi a HEAD, que certaines sondes emploient', async () => {
    const r = await fetch(base, { method: 'HEAD' });
    expect(r.status).toBe(200);
  });
});

describe('le montage', () => {
  const index = lire('apps/api/src/index.ts');

  it('est monte sous /api/v1, le seul prefixe que nginx relaie', () => {
    expect(index).toContain("app.use('/api/v1/sante', santeRoutes);");
    expect(lire('apps/web/nginx.conf')).toMatch(/location \/api\/ \{/);
  });

  // Son propre quota : la sonde ne consomme pas celui des personnes.
  it('avant le quota general, et avant le journal d audit', () => {
    const sante = index.indexOf("app.use('/api/v1/sante', santeRoutes);");
    expect(sante).toBeGreaterThan(-1);
    expect(sante).toBeLessThan(index.indexOf("app.use('/api/v1', apiLimiter);"));
    expect(sante).toBeLessThan(index.indexOf("app.use('/api/v1', auditRequest);"));
  });

  it('apres la regle « jamais en cache »', () => {
    expect(index.indexOf("app.use('/api/v1', sansCache);"))
      .toBeLessThan(index.indexOf("app.use('/api/v1/sante', santeRoutes);"));
  });
});
