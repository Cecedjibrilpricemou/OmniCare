// Aucune route n'est cachée par une route à identifiant déclarée avant elle.
//
// Express prend la première route qui correspond. `GET /patients/:id`, déclarée
// avant `GET /patients/factures-visite`, recevait donc la demande du patient :
// « factures-visite » y était lu comme un identifiant, la garde des soignants
// refusait le patient, et sa liste de factures restait vide. Rien ne le
// signalait : chaque route, prise seule, était juste.
//
// Ce test parcourt tous les routeurs et refuse qu'une route soit atteignable
// seulement en théorie, parce qu'une autre plus haut lui prend ses demandes.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports */
import { readdirSync } from 'fs';
import { join } from 'path';

type RouteLue = { route?: { path: string; methods: Record<string, boolean> } };

/** La route `avant` capte-t-elle toutes les demandes que viserait `apres` ? */
function capte(avant: string, apres: string): boolean {
  const a = avant.split('/');
  const b = apres.split('/');
  if (a.length !== b.length) return false;
  return a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
}

const DOSSIER = join(__dirname, '..', 'src', 'routes');
const FICHIERS = readdirSync(DOSSIER).filter((f) => f.endsWith('.routes.ts')).map((f) => f.replace('.routes.ts', ''));

const masquees: string[] = [];
for (const fichier of FICHIERS) {
  const routeur = require(`../src/routes/${fichier}.routes`).default as { stack: RouteLue[] };
  const routes = routeur.stack.filter((c) => c.route).map((c) => c.route!);
  routes.forEach((apres, j) => {
    for (const avant of routes.slice(0, j)) {
      for (const m of Object.keys(apres.methods)) {
        if (apres.methods[m] && avant.methods[m] && avant.path !== apres.path && capte(avant.path, apres.path)) {
          masquees.push(`${fichier} ${m.toUpperCase()} ${apres.path} (cachee par ${avant.path})`);
        }
      }
    }
  });
}

describe('ordre des routes', () => {
  it('parcourt bien tous les routeurs', () => {
    expect(FICHIERS.length).toBeGreaterThan(40);
  });

  it('aucune route fixe n est cachee par une route a identifiant declaree avant elle', () => {
    expect(masquees).toEqual([]);
  });
});

export {};
