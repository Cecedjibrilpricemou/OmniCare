// La fiche medicale du patient, vue par un medecin (EF-02-05, 2026-11-28).
//
// Le patient peut ne pas partager sa fiche (groupe sanguin, allergies,
// maladies chroniques). Le medecin garde l'identite - il soigne une personne
// qu'il sait nommer - mais les champs sont vides, et `ficheNonPartagee` le
// dit : l'ecran ne doit pas laisser croire « aucune allergie ».
jest.mock('../src/config/prisma', () => ({ prisma: { patientProfile: { findUnique: jest.fn() } } }));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/utils/jwt.utils', () => ({ generateTokenPair: jest.fn() }));
jest.mock('../src/services/access-control.service', () => ({
  assertCanAccessPatient: jest.fn(),
  buildPatientWhereForUser: jest.fn(),
}));
jest.mock('../src/services/acces-dossier.service', () => ({
  assertHistoriqueSiMedecin: jest.fn(),
  filtrePatientsLisibles: jest.fn(),
  partiesLisibles: jest.fn(),
}));

import { getPatientById } from '../src/services/patient.service';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: { patientProfile: { findUnique: M } } };
const { partiesLisibles } = jest.requireMock('../src/services/acces-dossier.service') as { partiesLisibles: M };

const FICHE = {
  id: 'pat-1', groupeSanguin: 'O+', allergies: ['Penicilline'], maladiesChroniques: ['HTA'],
  utilisateur: { prenom: 'Awa', nom: 'Diallo' },
};
const medecin = { userId: 'med-1', role: 'MEDECIN', sessionId: 's' } as JwtPayload;

beforeEach(() => {
  jest.clearAllMocks();
  prisma.patientProfile.findUnique.mockResolvedValue(FICHE);
});

describe('la fiche du patient pour un medecin', () => {
  it('partagee : telle quelle', async () => {
    partiesLisibles.mockResolvedValue(['FICHE', 'RESULTATS']);
    const p = await getPatientById(medecin, 'pat-1');
    expect(p).toMatchObject({ groupeSanguin: 'O+', allergies: ['Penicilline'] });
    expect(p).not.toHaveProperty('ficheNonPartagee');
  });

  it('non partagee : champs vides, et dit comme tel ; l identite reste', async () => {
    partiesLisibles.mockResolvedValue(['RESULTATS']);
    const p = await getPatientById(medecin, 'pat-1');
    expect(p).toMatchObject({
      groupeSanguin: null, allergies: [], maladiesChroniques: [], ficheNonPartagee: true,
      utilisateur: { prenom: 'Awa', nom: 'Diallo' },
    });
  });

  it('les autres metiers ne sont pas concernes', async () => {
    const accueil = { userId: 'acc-1', role: 'AGENT_ACCUEIL', sessionId: 's' } as JwtPayload;
    const p = await getPatientById(accueil, 'pat-1');
    expect(p).toMatchObject({ allergies: ['Penicilline'] });
    expect(partiesLisibles).not.toHaveBeenCalled();
  });
});
