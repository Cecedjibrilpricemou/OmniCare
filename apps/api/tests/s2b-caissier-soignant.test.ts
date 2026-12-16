// S2b, règles 3 et 4 : un caissier ne voit aucun diagnostic, un soignant ne
// voit aucun montant.
//
// Deux niveaux :
// - **la porte du dossier** : les rôles sans soin (caissier, assureur,
//   livreur) n'ont aucune relation de soin, donc aucun patient ni aucune
//   consultation ne leur est lisible, quelle que soit la route ;
// - **les routes** : un caissier n'atteint aucune route médicale, un
//   soignant aucune route d'argent, sauf exception écrite ici avec sa raison.
// Les prix des lits cachés au soignant sont vérifiés par hospitalisation.test.ts.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({
  prisma: { utilisateur: { findUnique: jest.fn() }, structureSante: { findUnique: jest.fn() } },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

import { buildConsultationWhereForUser, buildPatientWhereForUser } from '../src/services/access-control.service';
import { inventaireDesRoutes, ouverteA } from './outils/inventaire-routes';

const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { utilisateur: { findUnique: jest.Mock } } };

const INTERDIT = { id: '__forbidden__' };
const SOIGNANTS = ['MEDECIN', 'SAGE_FEMME', 'INFIRMIER', 'ASC', 'ASC_SUPERVISOR', 'TECHNICIEN_LABO'];

/** Ce qui, dans un chemin, parle de soin. */
const MEDICAL = /consultation|diagnost|ordonnance|resultat|analyse|dossier|plan|soin|triage|vaccin|episode|examen|antecedent|fhir|constante|orientation|visite|hospitalis|bris/;
/** Ce qui, dans un chemin, parle d'argent. */
const ARGENT = /factur|tarif|financ|caisse|encaiss|bordereau|prix|a-rendre|rendus|reversement|commission|paiement|payer|montant/;

/** Routes médicales par leur nom, mais sans contenu médical pour le caissier. */
const CAISSIER_AUTORISE: Record<string, string> = {
  'bris-de-glace GET /': 'le gestionnaire ne rend a chacun que ses propres acces d urgence : aucun pour un caissier',
  'hospitalisation GET /': 'nom du patient et son lit, jamais son motif ni son diagnostic (hospitalisation.service)',
  'hospitalisation GET /visites/:idEpisode': 'le sejour de la visite : lit et dates, sans motif',
  'hospitalisation POST /:id/valider-sortie': 'la caisse valide une sortie soldee',
  'hospitalisation POST /:id/accord-assureur': 'accord de prise en charge, un document d argent',
  'ordonnance GET /:id': 'assertCanAccessConsultation : aucune consultation n est lisible par un caissier (teste ci-dessous)',
  'ordonnance GET /:id/document': 'meme controle',
};

/**
 * A1a (2026-12-16) : au laboratoire autonome, le laborantin recoit le patient
 * et encaisse ses analyses (choix du produit). La caisse le refuse partout
 * ailleurs : caisseDe n'ouvre la caisse au laborantin que si sa structure est
 * un LABORATOIRE (teste dans caisse-clinique.test.ts).
 */
const SOIGNANT_AUTORISE: Record<string, string> = {
  'TECHNICIEN_LABO caisse-clinique': 'la caisse du laboratoire autonome, et elle seule (caisseDe)',
};

const routes = inventaireDesRoutes();

describe('la porte du dossier reste fermee aux roles sans soin', () => {
  it.each(['CAISSIER', 'ASSUREUR', 'LIVREUR'])('%s : aucun patient, aucune consultation', async (role) => {
    prisma.utilisateur.findUnique.mockResolvedValue({
      role, idStructure: 'st-1',
      patientProfile: null, ascProfile: null, medecinProfile: null, pharmacienProfile: null,
    });
    const user = { userId: 'u-1', role, sessionId: 's' } as never;
    expect(await buildPatientWhereForUser(user)).toEqual(INTERDIT);
    expect(await buildConsultationWhereForUser(user)).toEqual(INTERDIT);
  });
});

describe('un caissier n atteint aucune route medicale', () => {
  it('hors exceptions ecrites', () => {
    const fautives = routes
      .filter((r) => ouverteA(r, 'CAISSIER') && MEDICAL.test(`${r.fichier} ${r.chemin}`))
      .map((r) => r.clef)
      .filter((clef) => !CAISSIER_AUTORISE[clef]);
    expect(fautives).toEqual([]);
  });

  it('chaque exception existe encore', () => {
    const cles = new Set(routes.map((r) => r.clef));
    expect(Object.keys(CAISSIER_AUTORISE).filter((clef) => !cles.has(clef))).toEqual([]);
  });
});

describe('un soignant n atteint aucune route d argent', () => {
  it.each(SOIGNANTS)('%s', (role) => {
    const fautives = routes
      .filter((r) => ouverteA(r, role) && ARGENT.test(`${r.fichier} ${r.chemin}`))
      .filter((r) => !SOIGNANT_AUTORISE[`${role} ${r.fichier}`])
      .map((r) => r.clef);
    expect(fautives).toEqual([]);
  });

  it('chaque exception existe encore', () => {
    const fichiers = new Set(routes.map((r) => r.fichier));
    expect(Object.keys(SOIGNANT_AUTORISE).filter((c) => !fichiers.has(c.split(' ')[1]!))).toEqual([]);
  });
});
