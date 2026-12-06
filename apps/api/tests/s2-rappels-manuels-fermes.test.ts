// S2 (D2) : plus de SMS ni de rappel déclenchés à la main sans contrôle.
//
// Six routes ne regardaient pas qui les appelait :
// - POST /notifications/sms : une structure écrivait à n'importe quel numéro ;
// - POST /notifications/rappel/rendez-vous/:id, /rappel/vaccination/:id :
//   un ASC rappelait le rendez-vous ou le vaccin de n'importe quel patient ;
// - POST /notifications/alerte/stock/:id : l'alerte de stock d'un autre ASC ;
// - POST /notifications/referencement/:id : la réponse d'un référencement
//   annoncée au patient par un médecin qui n'y était pour rien ;
// - GET /notifications/rappels/verifier : les identifiants du pays entier.
// Aucun écran ne s'en servait. Ce test empêche leur retour sans qu'on le voie.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({ prisma: {} }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

/* eslint-disable @typescript-eslint/no-require-imports */
const routeur = require('../src/routes/notification.routes').default as {
  stack: { route?: { path: string; methods: Record<string, boolean> } }[];
};
const service = require('../src/services/notification.service') as Record<string, unknown>;

const FERMEES = [
  ['post', '/sms'],
  ['post', '/rappel/rendez-vous/:id'],
  ['post', '/rappel/vaccination/:id'],
  ['post', '/alerte/stock/:id'],
  ['post', '/referencement/:id'],
  ['get', '/rappels/verifier'],
] as const;

describe('rappels et SMS declenches a la main', () => {
  it.each(FERMEES)('%s %s n existe plus', (methode, chemin) => {
    const trouvees = routeur.stack.filter((c) => c.route?.path === chemin && c.route.methods[methode]);
    expect(trouvees).toHaveLength(0);
  });

  it('les fonctions qui ne servaient qu a ces routes sont retirees', () => {
    for (const nom of ['envoyerRappelRendezVous', 'envoyerRappelVaccination', 'envoyerAlerteStock', 'envoyerNotificationReferencement']) {
      expect({ nom, present: service[nom] !== undefined }).toEqual({ nom, present: false });
    }
  });

  it('le SMS en masse reste a l administration de la plateforme', () => {
    const masse = routeur.stack.find((c) => c.route?.path === '/sms/masse');
    expect(masse).toBeDefined();
  });
});

export {};
