// S2b : l'administration de la plateforme ne lit aucun contenu médical
// (décision du 2026-12-07).
//
// Super administrateur, administration nationale et régionale voient des
// chiffres : patients, livreurs, pharmacies, cliniques, hôpitaux, assurances.
// Ils ne lisent ni ordonnance, ni commande de médicaments, ni dossier, ni son
// export. Avant cette décision, ils ouvraient n'importe quelle ordonnance du
// pays, avec le nom du patient et ses médicaments.
process.env['JWT_SECRET'] ??= 'test-secret-au-moins-seize-caracteres';
process.env['JWT_REFRESH_SECRET'] ??= 'test-refresh-au-moins-seize-caracteres';
process.env['DB_ENCRYPTION_KEY'] ??= '0'.repeat(64);
process.env['DATABASE_URL'] ??= 'postgresql://test:test@127.0.0.1:5432/test';

jest.mock('../src/config/prisma', () => ({
  prisma: { ordonnance: { findUnique: jest.fn() }, commande: { findUnique: jest.fn() } },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));

import { documentOrdonnance, getOrdonnance } from '../src/services/ordonnance-vue.service';
import { assertPeutLireCommande } from '../src/services/commande.service';
import { ADMINISTRATION_PLATEFORME, SecretMedicalError } from '../src/utils/secret-medical';
import { inventaireDesRoutes, ouverteA } from './outils/inventaire-routes';

const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { ordonnance: { findUnique: jest.Mock }; commande: { findUnique: jest.Mock } };
};

/** Ce qui, dans un chemin, parle de soin. */
const MEDICAL = /consultation|diagnost|ordonnance|resultat|analyse|dossier|soin|triage|vaccin|episode|examen|antecedent|fhir|constante|orientation|visite|hospitalis|bris|commande|patient/;

/** Ouvertes à l'administration et médicales par leur nom, mais sans contenu médical pour elle. */
const AUTORISEES: Record<string, string> = {
  'admin-structure GET /structures/:id/dossier': 'le dossier d agrement d une structure, pas d un patient',
  'analytics GET /vaccinations/couverture': 'taux de couverture, aucun nom',
  'auth POST /telephone/demande': 'changer son propre numero',
  'bris-de-glace GET /': 'la liste des acces d urgence, a relire : qui, quand, pourquoi, sans le dossier',
  'bris-de-glace POST /:id/reviser': 'la relecture d un acces d urgence',
  'candidature-livreur POST /:id/analyse': 'l analyse d une candidature de livreur',
  'commande GET /:id': 'refus SECRET_MEDICAL dans assertPeutLireCommande (teste ci-dessous)',
  'commande GET /:id/alternatives': 'patient ou prescripteur seulement (pharmacie-alternative.service)',
  'demande-agrement POST /:id/analyse': 'l analyse d une demande d agrement de structure',
  'ordonnance GET /:id': 'refus SECRET_MEDICAL dans getOrdonnance (teste ci-dessous)',
  'ordonnance GET /:id/document': 'refus SECRET_MEDICAL dans documentOrdonnance (teste ci-dessous)',
  'vaccination GET /stats': 'chiffres agreges par vaccin, aucun nom',
};

const routes = inventaireDesRoutes();
const qui = (role: string) => ({ userId: 'u-adm', role, sessionId: 's' }) as never;

beforeEach(() => jest.clearAllMocks());

describe('l administration de la plateforme ne lit aucun contenu medical', () => {
  it('aucune route medicale ne lui est ouverte, hors exceptions ecrites', () => {
    const fautives = routes
      .filter((r) => ADMINISTRATION_PLATEFORME.some((role) => ouverteA(r, role)) && MEDICAL.test(`${r.fichier} ${r.chemin}`))
      .map((r) => r.clef)
      .filter((clef) => !AUTORISEES[clef]);
    expect(fautives).toEqual([]);
  });

  it('l export du dossier lui est ferme', () => {
    const fhir = routes.filter((r) => r.fichier === 'fhir');
    expect(fhir.length).toBeGreaterThan(0);
    for (const r of fhir) {
      for (const role of ADMINISTRATION_PLATEFORME) expect({ clef: r.clef, role, ouverte: ouverteA(r, role) }).toEqual({ clef: r.clef, role, ouverte: false });
    }
  });

  it.each(ADMINISTRATION_PLATEFORME)('%s : ni ordonnance, ni son document, ni commande, sans meme les lire', async (role) => {
    await expect(getOrdonnance(qui(role), 'o-1')).rejects.toBeInstanceOf(SecretMedicalError);
    await expect(documentOrdonnance(qui(role), 'o-1')).rejects.toBeInstanceOf(SecretMedicalError);
    await expect(assertPeutLireCommande(qui(role), 'c-1')).rejects.toBeInstanceOf(SecretMedicalError);
    expect(prisma.ordonnance.findUnique).not.toHaveBeenCalled();
    expect(prisma.commande.findUnique).not.toHaveBeenCalled();
  });

  it('le refus porte un code que l ecran peut lire', () => {
    const e = new SecretMedicalError();
    expect(e.statusCode).toBe(403);
    expect(e.details).toEqual({ code: 'SECRET_MEDICAL' });
  });
});
