// La carte des cliniques et des laboratoires (EF-11-01, 2026-12-02).
//
// Ce que ce fichier tient :
//   - la carte publique ne montre que les cliniques et laboratoires actifs et
//     non supprimes, sans rien d'autre que ce qu'ils affichent a leur porte ;
//   - l'administrateur de la structure pose sa position, jamais celle d'une
//     autre, et jamais une demi-position ; une pharmacie garde sa propre page.
import { ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    structureSante: { findMany: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
    utilisateur: { findUnique: jest.fn() },
  };
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { structureSante: { findMany: M; findUniqueOrThrow: M; update: M }; utilisateur: { findUnique: M } };
};

import {
  definirHorairesDeMaStructure, definirPositionDeMaStructure, horairesDeMaStructure, listerStructuresCarte, positionDeMaStructure,
} from '../src/services/structures-carte.service';

beforeEach(() => jest.clearAllMocks());

describe('la carte publique', () => {
  it('ne cherche que les lieux de soins actifs et non supprimes : ni pharmacie, ni assurance', async () => {
    prisma.structureSante.findMany.mockResolvedValue([{
      id: 's-1', nom: 'Clinique Ambroise', type: 'CLINIQUE', adresse: 'Route du Niger', commune: 'Ratoma',
      quartier: 'Kipé', telephone: '620000000', latitude: 9.6, longitude: -13.6, horaires: null,
    }]);
    const vue = await listerStructuresCarte();

    const requete = prisma.structureSante.findMany.mock.calls[0][0];
    expect(requete.where).toEqual({ type: { in: ['CLINIQUE', 'LABORATOIRE', 'POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU'] }, estActive: true, supprimeeLe: null });
    expect(Object.keys(requete.select).sort()).toEqual(
      ['adresse', 'commune', 'email', 'horaires', 'id', 'latitude', 'longitude', 'nom', 'quartier', 'telephone', 'telephone2', 'type'],
    );
    expect(vue[0]).toEqual(expect.objectContaining({ nom: 'Clinique Ambroise', type: 'CLINIQUE', latitude: 9.6 }));
    // Sans horaires saisis, on ne devine pas.
    expect(vue[0].ouverture.ouvert).toBeNull();
  });
});

describe('ma position', () => {
  const ADMIN = { role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } };

  it('l administrateur pose sa structure, et seulement la sienne', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
    prisma.structureSante.update.mockResolvedValue({ nom: 'Clinique', adresse: null, commune: null, latitude: 9.6, longitude: -13.6 });
    await definirPositionDeMaStructure('u-adm', { latitude: 9.6, longitude: -13.6 });
    expect(prisma.structureSante.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'cl-1' }, data: { latitude: 9.6, longitude: -13.6 },
    }));
  });

  it('peut retirer sa position, pas en poser une moitie', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
    await expect(definirPositionDeMaStructure('u-adm', { latitude: 9.6, longitude: null })).rejects.toBeInstanceOf(ValidationError);
    prisma.structureSante.update.mockResolvedValue({});
    await definirPositionDeMaStructure('u-adm', { latitude: null, longitude: null });
    expect(prisma.structureSante.update).toHaveBeenCalledWith(expect.objectContaining({ data: { latitude: null, longitude: null } }));
  });

  it('pas sans structure, pas pour une pharmacie, pas pour un autre role', async () => {
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ role: 'ADMIN_STRUCTURE', idStructure: null, structure: null });
    await expect(positionDeMaStructure('u')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ ...ADMIN, structure: { type: 'PHARMACIE' } });
    await expect(positionDeMaStructure('u')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ ...ADMIN, role: 'MEDECIN' });
    await expect(positionDeMaStructure('u')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.structureSante.findUniqueOrThrow).not.toHaveBeenCalled();
  });
});

describe('mes horaires', () => {
  const ADMIN = { role: 'ADMIN_STRUCTURE', idStructure: 'lab-1', structure: { type: 'LABORATOIRE' } };
  const SEMAINE = { '1': { ouvre: '08:00', ferme: '18:00' }, '0': null };

  it('l administrateur enregistre les horaires de sa structure', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
    prisma.structureSante.update.mockResolvedValue({ horaires: SEMAINE });
    const vue = await definirHorairesDeMaStructure('u-adm', { horaires: SEMAINE });
    expect(prisma.structureSante.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'lab-1' }, data: { horaires: SEMAINE } }));
    expect(vue.horaires).not.toBeNull();
  });

  it('accepte des urgences ouvertes 24 h/24', async () => {
    // 2026-12-16 : 00:00 -> 00:00, toute la journee, chaque jour.
    prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
    const TOUJOURS = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((j) => [j, { ouvre: '00:00', ferme: '00:00' }]));
    prisma.structureSante.update.mockResolvedValue({ horaires: TOUJOURS });
    const vue = await definirHorairesDeMaStructure('u-adm', { horaires: TOUJOURS });
    expect(vue.etat).toEqual({ ouvert: true, fermeA: null, permanent: true, prochaine: null });
  });

  it('refuse une heure illisible', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
    await expect(definirHorairesDeMaStructure('u-adm', { horaires: { '1': { ouvre: '18h', ferme: '08:00' } } })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.structureSante.update).not.toHaveBeenCalled();
  });

  it('sans horaires saisis, on ne devine pas ; pas pour une pharmacie', async () => {
    prisma.utilisateur.findUnique.mockResolvedValueOnce(ADMIN);
    prisma.structureSante.findUniqueOrThrow.mockResolvedValue({ horaires: null });
    expect((await horairesDeMaStructure('u-adm')).etat.ouvert).toBeNull();
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ ...ADMIN, structure: { type: 'PHARMACIE' } });
    await expect(horairesDeMaStructure('u-adm')).rejects.toBeInstanceOf(ForbiddenError);
  });
});
