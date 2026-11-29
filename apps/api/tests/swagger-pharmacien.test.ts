// Chaque route de la pharmacie est documentee dans Swagger (2026-11-28).
//
// Le cahier des charges impose que chaque livraison reference ses exigences
// dans Swagger. Le 2026-09-25, 2 routes pharmacien sur 10 l'etaient ; le
// 2026-11-28, 22 sur 49. Ce test lit le fichier des routes et compare : une
// route ajoutee sans sa documentation le fait echouer, avec son nom.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

jest.mock('../src/services/parametres.service', () => ({ getIdentitePlateforme: jest.fn() }));

import { swaggerDocument } from '../src/config/swagger';

const METHODES = ['get', 'post', 'put', 'patch', 'delete'] as const;

function routesDuFichier(fichier: string, prefixe: string): string[] {
  const source = readFileSync(join(__dirname, '..', 'src', 'routes', fichier), 'utf8');
  const routes: string[] = [];
  for (const m of source.matchAll(/router\.(get|post|put|patch|delete)\('([^']+)'/g)) {
    // Express ecrit `:id`, OpenAPI `{id}`.
    routes.push(`${m[1].toUpperCase()} ${prefixe}${m[2].replace(/:(\w+)/g, '{$1}')}`);
  }
  return routes;
}

function routesDocumentees(): Set<string> {
  const chemins = swaggerDocument.paths as Record<string, Partial<Record<(typeof METHODES)[number], unknown>>>;
  const documentees = new Set<string>();
  for (const [chemin, operations] of Object.entries(chemins)) {
    for (const m of METHODES) if (operations[m]) documentees.add(`${m.toUpperCase()} ${chemin}`);
  }
  return documentees;
}

describe('Swagger : la pharmacie', () => {
  it('chaque route de pharmacien.routes.ts est documentee', () => {
    const routes = routesDuFichier('pharmacien.routes.ts', '/api/v1/pharmacien');
    expect(routes.length).toBeGreaterThan(40);
    const documentees = routesDocumentees();
    expect(routes.filter((r) => !documentees.has(r))).toEqual([]);
  });

  it('chaque route documentee porte un resume et la securite', () => {
    const chemins = swaggerDocument.paths as Record<string, Record<string, { summary?: string; security?: unknown[] }>>;
    const sansResume = Object.entries(chemins)
      .filter(([c]) => c.startsWith('/api/v1/pharmacien'))
      .flatMap(([c, ops]) => Object.entries(ops).filter(([, op]) => !op.summary || !op.security).map(([m]) => `${m} ${c}`));
    expect(sansResume).toEqual([]);
  });
});
