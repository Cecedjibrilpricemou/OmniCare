// Le compteur de visites (decision du 2026-12-07) : sans cookie, sans outil
// exterieur, et sans garder d'adresse. On le verifie contre un faux Redis en
// memoire, qui compte exactement (un vrai HyperLogLog estime).
import { readFileSync } from 'fs';
import { join } from 'path';

class FauxRedis {
  chaines = new Map<string, string>();
  ensembles = new Map<string, Set<string>>();
  ajouts: string[] = [];

  async set(k: string, v: string, _ex: string, _s: number, nx: string) {
    if (nx === 'NX' && this.chaines.has(k)) return null;
    this.chaines.set(k, v);
    return 'OK';
  }
  async get(k: string) { return this.chaines.get(k) ?? null; }
  async mget(...ks: string[]) { return ks.map((k) => this.chaines.get(k) ?? null); }
  async pfcount(...ks: string[]) {
    const union = new Set<string>();
    for (const k of ks) for (const v of this.ensembles.get(k) ?? []) union.add(v);
    return union.size;
  }
  multi() {
    const ops: (() => void)[] = [];
    const m = {
      incr: (k: string) => { ops.push(() => this.chaines.set(k, String(Number(this.chaines.get(k) ?? 0) + 1))); return m; },
      expire: () => m,
      setnx: (k: string, v: string) => { ops.push(() => { if (!this.chaines.has(k)) this.chaines.set(k, v); }); return m; },
      pfadd: (k: string, v: string) => {
        ops.push(() => { this.ajouts.push(v); if (!this.ensembles.has(k)) this.ensembles.set(k, new Set()); this.ensembles.get(k)!.add(v); });
        return m;
      },
      exec: async () => { ops.forEach((o) => o()); return []; },
    };
    return m;
  }
}

let redis: FauxRedis | null = null;
jest.mock('../src/config/redis', () => ({ getRedis: () => redis }));
jest.mock('../src/config/logger', () => ({ logger: { warn: jest.fn() } }));

import { derniersJours, getAudience, noterCompteActif, noterVisite, oublierComptesEnMemoire } from '../src/services/audience.service';

const CHROME = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const LUNDI = new Date('2026-12-07T09:00:00Z');
const MARDI = new Date('2026-12-08T09:00:00Z');
const visite = (ip: string, maintenant: Date, connecte = false, userAgent = CHROME) => noterVisite({ ip, userAgent, connecte }, maintenant);
/** Laisser partir les ecritures que le controle de connexion n'attend pas. */
const ecritures = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  redis = new FauxRedis();
  oublierComptesEnMemoire();
});

describe('compter une page vue', () => {
  it('compte la page et le visiteur sans compte', async () => {
    await visite('41.79.1.1', LUNDI);
    await visite('41.79.1.1', LUNDI);
    await visite('41.79.1.2', LUNDI);
    const a = await getAudience(LUNDI);
    expect(a.pagesVues.aujourdHui).toBe(3);
    expect(a.visiteurs.aujourdHui).toBe(2);
    expect(a.depuis).toBe('2026-12-07');
  });

  it('une personne connectee compte ses pages, pas comme visiteur sans compte', async () => {
    await visite('41.79.1.1', LUNDI, true);
    const a = await getAudience(LUNDI);
    expect(a.pagesVues.aujourdHui).toBe(1);
    expect(a.visiteurs.aujourdHui).toBe(0);
  });

  it('ignore les robots et les apercus de liens', async () => {
    await visite('41.79.1.1', LUNDI, false, 'WhatsApp/2.23.20');
    await visite('41.79.1.1', LUNDI, false, 'Googlebot/2.1');
    await noterVisite({ ip: '41.79.1.1', userAgent: undefined, connecte: false }, LUNDI);
    expect((await getAudience(LUNDI)).pagesVues.aujourdHui).toBe(0);
  });

  it("ne garde jamais l'adresse : un code du jour, qui change le lendemain", async () => {
    await visite('41.79.1.1', LUNDI);
    await visite('41.79.1.1', MARDI);
    const [lundi, mardi] = redis!.ajouts;
    expect(lundi).toMatch(/^[0-9a-f]{64}$/);
    expect(lundi).not.toBe(mardi);
    const tout = JSON.stringify([...redis!.chaines, ...[...redis!.ensembles].map(([k, s]) => [k, [...s]])]);
    expect(tout).not.toContain('41.79.1.1');
    expect(tout).not.toContain('Android');
  });
});

describe('compter les comptes', () => {
  it("un compte compte une fois par jour, et n'ecrit qu'une fois", async () => {
    noterCompteActif('u-1', LUNDI);
    noterCompteActif('u-1', LUNDI);
    noterCompteActif('u-2', LUNDI);
    await ecritures();
    expect(redis!.ajouts).toEqual(['u-1', 'u-2']);
    noterCompteActif('u-1', MARDI);
    await ecritures();
    const a = await getAudience(MARDI);
    expect(a.comptes).toEqual({ aujourdHui: 1, septJours: 2, trenteJours: 2 });
  });

  it('le controle de connexion compte chaque compte qui passe', () => {
    const source = readFileSync(join(__dirname, '../src/middlewares/auth.middleware.ts'), 'utf8');
    expect(source).toMatch(/noterCompteActif\(req\.user\.userId\)/);
  });
});

describe('lire les visites', () => {
  it('aujourd hui, 7 jours, 30 jours : un visiteur revenu compte une fois', async () => {
    const il_y_a = (j: number) => new Date(LUNDI.getTime() - j * 86_400_000);
    await visite('41.79.1.1', il_y_a(0));
    await visite('41.79.1.1', il_y_a(3));
    await visite('41.79.1.9', il_y_a(10));
    await visite('41.79.1.9', il_y_a(40));
    const a = await getAudience(LUNDI);
    expect(a.pagesVues).toEqual({ aujourdHui: 1, septJours: 2, trenteJours: 3 });
    // Le sel change chaque jour : le meme appareil, deux jours differents,
    // donne deux codes. Sur 7 jours, l'estimation reste haute d'autant.
    expect(a.visiteurs.aujourdHui).toBe(1);
    expect(a.visiteurs.trenteJours).toBe(3);
  });

  it('les 30 jours glissants commencent aujourd hui', () => {
    const j = derniersJours(LUNDI, 30);
    expect(j[0]).toBe('2026-12-07');
    expect(j[29]).toBe('2026-11-08');
  });

  it('sans Redis : le dit, et ne compte rien', async () => {
    redis = null;
    await visite('41.79.1.1', LUNDI);
    noterCompteActif('u-1', LUNDI);
    expect(await getAudience(LUNDI)).toEqual({
      disponible: false, depuis: null,
      visiteurs: { aujourdHui: 0, septJours: 0, trenteJours: 0 },
      pagesVues: { aujourdHui: 0, septJours: 0, trenteJours: 0 },
      comptes: { aujourdHui: 0, septJours: 0, trenteJours: 0 },
    });
  });
});
