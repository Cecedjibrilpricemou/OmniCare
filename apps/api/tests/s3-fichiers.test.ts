// S3, point 5 : les fichiers, les exports, et ce que les adresses laissent
// derriere elles.
//
//   - aucune reponse de l'API gardee par le navigateur (documents imprimables,
//     dossier, exports), sauf les listes publiques ;
//   - ni le journal de l'API ni celui de nginx n'ecrivent ce qui suit « ? »,
//     ou une recherche porte le nom ou le telephone tape.
import { readFileSync } from 'fs';
import { join } from 'path';
import type { NextFunction, Request, Response } from 'express';

jest.mock('../src/config/logger', () => ({
  logger: { http: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { logger } from '../src/config/logger';
import { PREFIXES_PUBLICS, sansCache } from '../src/middlewares/sans-cache.middleware';
import { requestContextMiddleware } from '../src/middlewares/request-context.middleware';

const RACINE = join(__dirname, '..', '..', '..');
const lire = (chemin: string) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n/g, '\n');

function enTeteCache(chemin: string): string | undefined {
  const entetes: Record<string, string> = {};
  const res = { setHeader: (n: string, v: string) => { entetes[n] = v; } } as unknown as Response;
  const suite = jest.fn() as unknown as NextFunction;
  sansCache({ path: chemin } as Request, res, suite);
  expect(suite).toHaveBeenCalled();
  return entetes['Cache-Control'];
}

describe('S3 fichiers : rien de l API ne reste dans le navigateur', () => {
  it.each([
    ['un document imprimable', '/ordonnances/o1/document'],
    ['un compte rendu', '/consultations/c1/compte-rendu'],
    ['une fiche patient', '/patients/p1'],
    ['un export du journal', '/journal/export'],
    ['un export de donnees', '/analytics/export'],
    ['une piece justificative', '/admin-structure/pieces/x1'],
    ['un recu', '/pharmacien/ventes/v1/recu'],
    ['une liste au nom proche d une liste publique', '/medicaments-patient'],
  ])('%s : no-store', (_nom, chemin) => {
    expect(enTeteCache(chemin)).toBe('no-store');
  });

  it('les listes publiques gardent leur revalidation', () => {
    for (const p of PREFIXES_PUBLICS) {
      expect({ p, entete: enTeteCache(p) }).toEqual({ p, entete: undefined });
      expect({ p, entete: enTeteCache(`${p}/x`) }).toEqual({ p, entete: undefined });
    }
  });

  it('aucune liste publique ne touche un dossier, une personne ou un paiement', () => {
    const personnelles = /patient|consult|ordonn|commande|paiement|journal|compte|messag|resultat|hopital|labo|assur|rgpd|privacy|fhir|auth/i;
    for (const p of PREFIXES_PUBLICS) expect({ p, personnelle: personnelles.test(p) }).toEqual({ p, personnelle: false });
  });

  it('est monte avant toute route de l API', () => {
    const index = lire('apps/api/src/index.ts');
    const montage = index.indexOf("app.use('/api/v1', sansCache);");
    expect(montage).toBeGreaterThan(0);
    const routes = [...index.matchAll(/app\.(use|get|post)\('\/api\/v1[/']/g)].map((m) => m.index ?? 0);
    expect(Math.min(...routes)).toBe(montage);
  });
});

describe('S3 fichiers : le journal de l API sans ce qui suit « ? »', () => {
  it('ecrit le chemin, jamais la recherche', () => {
    const ecouteurs: (() => void)[] = [];
    const req = { headers: {}, method: 'GET', originalUrl: '/api/v1/patients?search=Diallo%20622000000' } as unknown as Request;
    const res = {
      statusCode: 200,
      setHeader: jest.fn(),
      on: (e: string, f: () => void) => { if (e === 'finish') ecouteurs.push(f); },
    } as unknown as Response;
    requestContextMiddleware(req, res, jest.fn());
    for (const f of ecouteurs) f();

    const ecrit = JSON.stringify((logger.http as jest.Mock).mock.calls);
    expect(ecrit).toContain('/api/v1/patients');
    expect(ecrit).not.toContain('Diallo');
    expect(ecrit).not.toContain('622000000');
    expect(ecrit).not.toContain('search');
  });
});

describe('S3 fichiers : le journal de nginx sans ce qui suit « ? »', () => {
  const nginx = lire('apps/web/nginx.conf');

  it('a un format qui n ecrit ni la requete entiere, ni les parametres, ni la page d origine', () => {
    const format = /log_format sans_parametres ([^;]+);/.exec(nginx)?.[1] ?? '';
    expect(format).toContain('$uri');
    for (const interdit of ['$request ', '$request"', '$request_uri', '$args', '$query_string', '$http_referer', '$arg_']) {
      expect({ interdit, present: format.includes(interdit) }).toEqual({ interdit, present: false });
    }
  });

  it('chaque journal d acces du site utilise ce format, ou est coupe', () => {
    const journaux = [...nginx.matchAll(/^\s*access_log ([^;]+);/gm)].map((m) => m[1]!.trim());
    expect(journaux).toContain('/var/log/nginx/access.log sans_parametres');
    for (const j of journaux) expect(j === 'off' || j.endsWith(' sans_parametres')).toBe(true);
  });
});
