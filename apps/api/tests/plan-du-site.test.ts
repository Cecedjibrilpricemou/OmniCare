// Le plan du site du front-office (/sitemap.xml), lu par Google (2026-12-28).
import express from 'express';
import type { AddressInfo } from 'net';
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../src/config/env', () => ({ env: { FRONTEND_URL: 'https://sante.exemple.gn/' } }));
jest.mock('../src/config/prisma', () => ({ prisma: { structureSante: { findMany: jest.fn() } } }));
jest.mock('../src/config/redis', () => ({ getRedis: jest.fn(() => null) }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { structureSante: { findMany: M } } };

import { PAGES_PUBLIQUES_REFERENCEES } from '@baobaoheath/shared-types';
import { PHARMACIES_MAX, adressesDuPlan, planEnXml } from '../src/services/plan-du-site.service';
import planDuSiteRoutes from '../src/routes/plan-du-site.routes';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

beforeEach(() => {
  prisma.structureSante.findMany.mockReset();
  prisma.structureSante.findMany.mockResolvedValue([{ id: 'ph-1' }, { id: 'ph-2' }]);
});

describe('adressesDuPlan', () => {
  it("les pages publiques puis chaque pharmacie, a l'adresse du front-office sans double barre", async () => {
    const adresses = await adressesDuPlan();
    expect(adresses[0]).toBe('https://sante.exemple.gn/');
    expect(adresses).toContain('https://sante.exemple.gn/faq');
    expect(adresses).toContain('https://sante.exemple.gn/cliniques-laboratoires');
    expect(adresses.slice(-2)).toEqual([
      'https://sante.exemple.gn/pharmacie/ph-1',
      'https://sante.exemple.gn/pharmacie/ph-2',
    ]);
    expect(adresses).toHaveLength(PAGES_PUBLIQUES_REFERENCEES.length + 2);
  });

  it('seulement les pharmacies ouvertes et non supprimees, avec un plafond', async () => {
    await adressesDuPlan();
    const args = prisma.structureSante.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ type: 'PHARMACIE', estActive: true, supprimeeLe: null });
    expect(args.select).toEqual({ id: true });
    expect(args.take).toBe(PHARMACIES_MAX);
  });

  it("jamais l'espace patient, la connexion, un QR code ni un formulaire d'ecriture", async () => {
    const adresses = (await adressesDuPlan()).join('\n');
    for (const prive of ['/patient', '/auth', '/q/', '/structures/', '/unauthorized']) {
      expect(adresses).not.toContain(prive);
    }
  });
});

describe('planEnXml', () => {
  it('un document sitemaps.org, chaque adresse echappee', () => {
    const xml = planEnXml(['https://a.gn/', 'https://a.gn/x?a=1&b=<2>']);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
    expect(xml).toContain('<url><loc>https://a.gn/</loc></url>');
    expect(xml).toContain('<loc>https://a.gn/x?a=1&amp;b=&lt;2&gt;</loc>');
    expect(xml.trimEnd().endsWith('</urlset>')).toBe(true);
  });
});

describe('GET /api/v1/plan-du-site', () => {
  let base: string;
  let fermer: () => void;

  beforeAll(async () => {
    const app = express();
    app.use('/api/v1/plan-du-site', planDuSiteRoutes);
    const serveur = app.listen(0);
    await new Promise<void>((ok) => serveur.once('listening', () => ok()));
    base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/api/v1/plan-du-site`;
    fermer = () => serveur.close();
  });
  afterAll(() => fermer());

  it('du XML, que les moteurs peuvent garder une heure', async () => {
    const r = await fetch(base, { headers: { 'X-Espace': 'front' } });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/xml');
    expect(r.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(await r.text()).toContain('<loc>https://sante.exemple.gn/pharmacie/ph-1</loc>');
  });

  it('aussi pour la V1 (sans en-tete d espace)', async () => {
    expect((await fetch(base)).status).toBe(200);
  });

  it("introuvable depuis l'espace professionnel et le back-office", async () => {
    for (const espace of ['pro', 'admin']) {
      const r = await fetch(base, { headers: { 'X-Espace': espace } });
      expect(r.status).toBe(404);
    }
    expect(prisma.structureSante.findMany).not.toHaveBeenCalled();
  });
});

describe("le branchement dans l'API", () => {
  it('monte apres le quota general et avant le journal des requetes', () => {
    const index = lire('apps/api/src/index.ts');
    const route = index.indexOf("app.use('/api/v1/plan-du-site', planDuSiteRoutes);");
    expect(route).toBeGreaterThan(index.indexOf("app.use('/api/v1', apiLimiter);"));
    expect(route).toBeLessThan(index.indexOf("app.use('/api/v1', auditRequest);"));
  });
});
