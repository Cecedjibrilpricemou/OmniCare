// S2 (D4) : plus de lancement de recherche de pharmacie à la main.
//
// `POST /commandes` acceptait l'identifiant de n'importe quelle ordonnance
// signée, sans vérifier que l'appelant soignait ce patient : un soignant
// envoyait aux pharmacies l'ordonnance d'un inconnu et recevait la commande en
// retour. Aucun écran ne s'en servait : l'appel part déjà à la signature.
// Ce test empêche le retour de la route sans qu'on le voie.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports */
const routeur = require('../src/routes/commande.routes').default as {
  stack: { route?: { path: string; methods: Record<string, boolean> } }[];
};

describe('lancement d une commande a la main', () => {
  it("le routeur des commandes n'a plus de POST /", () => {
    const trouvees = routeur.stack.filter((c) => c.route?.path === '/' && c.route.methods['post']);
    expect(trouvees).toHaveLength(0);
  });
});

export {};
