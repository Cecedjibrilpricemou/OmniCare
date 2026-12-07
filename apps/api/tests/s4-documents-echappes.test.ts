// S4 : un document imprimable ne laisse passer aucun texte saisi tel quel.
//
// Les documents s'ouvrent dans un onglet, sur l'origine de l'API. Un champ
// insere tel quel (un commentaire, un nom, une indication clinique) pourrait y
// poser un lien piege ou un faux formulaire, sous notre en-tete. Le compte
// rendu de consultation, l'ordonnance, les recus et le bordereau avaient deja
// leur test ; le bon d'examen de l'hopital et le compte rendu du laboratoire,
// non.
jest.mock('../src/config/prisma', () => ({
  prisma: { patientProfile: { findUnique: jest.fn() } },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/config/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../src/services/document-emetteur.service', () => ({
  identiteDocument: jest.fn(),
  structureDeDemandeAnalyse: jest.fn().mockResolvedValue('s1'),
}));
jest.mock('../src/services/parametres.service', () => ({ getIdentitePlateforme: jest.fn() }));

import type { DemandeAnalyseView } from '@baobaoheath/shared-types';
import { rendreBonExamen } from '../src/services/hopital.service';
import { rendreCompteRendu } from '../src/services/laboratoire.service';

const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { patientProfile: { findUnique: jest.Mock } } };
const { identiteDocument } = jest.requireMock('../src/services/document-emetteur.service') as { identiteDocument: jest.Mock };
const { getIdentitePlateforme } = jest.requireMock('../src/services/parametres.service') as { getIdentitePlateforme: jest.Mock };

const PIEGE = '<a href="https://piege.example">x</a><script>alert(1)</script>';

const personne = { id: 'u1', prenom: PIEGE, nom: PIEGE, role: 'MEDECIN' };
const examen = {
  id: 'e1', codeLoinc: PIEGE, libelle: PIEGE, categorie: PIEGE, specimen: PIEGE, unite: PIEGE, aJeun: false,
  consignes: PIEGE, prixGnf: null, refMin: null, refMax: null, refTexte: PIEGE, critiqueMin: null, critiqueMax: null,
};
const demande = {
  id: 'd1', numero: PIEGE, urgence: 'URGENT', statut: 'VALIDEE', indicationClinique: PIEGE, consignesPatient: `${PIEGE}\n${PIEGE}`,
  creeLe: '2026-12-01T10:00:00.000Z', transmiseLe: null, annuleeLe: null, motifAnnulation: PIEGE,
  idEpisode: 'ep1', numeroEpisode: PIEGE,
  patient: { id: 'p1', prenom: PIEGE, nom: PIEGE },
  prescripteur: personne,
  laboratoire: { id: 'l1', nom: PIEGE, type: 'LABORATOIRE', prefecture: PIEGE },
  lignes: [{
    id: 'li1', examen, commentaire: PIEGE,
    resultat: {
      id: 'r1', valeur: PIEGE, valeurNumerique: null, unite: PIEGE, refMin: null, refMax: null, refTexte: PIEGE,
      interpretation: 'ANORMAL', commentaire: PIEGE, saisiLe: '2026-12-01T11:00:00.000Z', saisiPar: personne, codeEchantillon: PIEGE,
    },
  }],
  lieuPrelevement: null, creneauPrelevement: null, recueLe: null, preleveeLe: null,
  valideeLe: '2026-12-01T12:00:00.000Z', valideur: personne,
  commentaireLaboratoire: PIEGE, commentaireMedecin: PIEGE, diffuseePatientLe: null,
  echantillons: [{ id: 'ech1', code: PIEGE, specimen: PIEGE, preleveLe: '2026-12-01T10:30:00.000Z', commentaire: PIEGE, preleveur: personne }],
  alerteCritiqueEnAttente: false,
} as unknown as DemandeAnalyseView;

const IDENTITE = { nom: PIEGE, slogan: PIEGE, copyright: PIEGE, logoUrl: null, telephone: PIEGE, emailContact: PIEGE };

beforeEach(() => {
  prisma.patientProfile.findUnique.mockResolvedValue({
    sexe: PIEGE, dateNaissance: new Date('1990-01-01'), qrCode: PIEGE, utilisateur: { telephone: PIEGE },
  });
  identiteDocument.mockResolvedValue(IDENTITE);
  getIdentitePlateforme.mockResolvedValue(IDENTITE);
});

function sansInjection(html: string): void {
  expect(html).not.toContain('<script>alert(1)');
  expect(html).not.toContain('<a href="https://piege.example"');
  expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
}

describe('S4 documents : aucun texte saisi ne sort tel quel', () => {
  it('le bon d examen de l hopital', async () => {
    sansInjection(await rendreBonExamen(demande));
  });

  it('le compte rendu du laboratoire', async () => {
    sansInjection(await rendreCompteRendu(demande));
  });

  it('le compte rendu du laboratoire, encore en brouillon', async () => {
    sansInjection(await rendreCompteRendu({ ...demande, statut: 'EN_ANALYSE', valideur: null } as unknown as DemandeAnalyseView));
  });
});
