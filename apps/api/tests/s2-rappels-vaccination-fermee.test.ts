// S2 (D3) : la liste des rappels de vaccination est fermée.
//
// `GET /vaccinations/rappels` rendait à tout soignant les patients du pays
// entier dont un vaccin arrivait à échéance : nom, téléphone, vaccin. Elle ne
// regardait ni la structure de l'appelant ni le consentement du patient.
// Aucun écran ne s'en servait. Ce test empêche son retour sans qu'on le voie.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports */
const routeur = require('../src/routes/vaccination.routes').default as {
  stack: { route?: { path: string; methods: Record<string, boolean> } }[];
};
const service = require('../src/services/vaccination.service') as Record<string, unknown>;

describe('rappels de vaccination a l echelle du pays', () => {
  it("le routeur des vaccinations n'a plus de GET /rappels", () => {
    const trouvees = routeur.stack.filter((c) => c.route?.path === '/rappels');
    expect(trouvees).toHaveLength(0);
  });

  it('le service ne sait plus les lister', () => {
    expect(service['getRappelsVaccination']).toBeUndefined();
  });
});

export {};
