// S2 : personne ne crée un dossier patient sans être connecté.
//
// `POST /patients` acceptait n'importe qui, sans connexion, et ouvrait en
// plus une session au nom du patient créé. Aucun écran ne s'en servait :
// - le patient s'inscrit par `/auth/register` ;
// - l'accueil passe par `/hopital/patients` ;
// - l'ASC passe par la synchronisation.
// La route est retirée. Ce test empêche qu'elle revienne sans qu'on le voie.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

type CoucheDuRouteur = { route?: { path: string; methods: Record<string, boolean> } };

describe('creation de patient hors connexion', () => {
  it("le routeur des patients n'a plus de POST /", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const routeur = require('../src/routes/patient.routes').default as { stack: CoucheDuRouteur[] };
    const postRacine = routeur.stack.filter((c) => c.route?.path === '/' && c.route.methods['post']);
    expect(postRacine).toHaveLength(0);
  });

  it('le service ne propose plus de creation de patient avec session', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const service = require('../src/services/patient.service') as Record<string, unknown>;
    expect(service['createPatient']).toBeUndefined();
  });
});
