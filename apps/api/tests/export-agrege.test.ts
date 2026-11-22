// L'export DHIS2 / CSV : des chiffres agreges, jamais un patient.
//
// Ce que ce fichier tient :
//   - l'export ne lit en base ni nom, ni identifiant de patient, ni motif, ni
//     constante : seulement la date, la prefecture et les diagnostics ;
//   - il compte par mois, prefecture et indicateur ; un diagnostic repete dans
//     une consultation ne compte qu'une fois ;
//   - le diagnostic est designe par son code CIM-11, son libelle a defaut ;
//   - le CSV et le format DHIS2 ne portent que ces chiffres ;
//   - la periode choisie a l'ecran (7j, 30j, 3m) devient une date de debut.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    consultation: { findMany: jest.fn() },
    vaccination: { findMany: jest.fn() },
    referencement: { findMany: jest.fn() },
  },
}));

import { agregerExport, exporterDonnees, indicateurDiagnostic, periodeMensuelle } from '../src/services/analytics.service';
import { debutDeLaPeriode } from '../src/controllers/analytics.controller';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { consultation: { findMany: M }; vaccination: { findMany: M }; referencement: { findMany: M } };
};

const NOV = new Date('2026-11-12T09:00:00Z');
const OCT = new Date('2026-10-30T09:00:00Z');

beforeEach(() => {
  jest.clearAllMocks();
  prisma.consultation.findMany.mockResolvedValue([
    { consulteeLE: NOV, patient: { prefecture: 'Conakry' }, diagnostics: [{ codeIcd11: '1F40', libelle: 'Paludisme' }, { codeIcd11: '1F40', libelle: 'Paludisme grave' }] },
    { consulteeLE: NOV, patient: { prefecture: 'Conakry' }, diagnostics: [{ codeIcd11: null, libelle: '  Fievre   typhoide ' }] },
    { consulteeLE: OCT, patient: { prefecture: 'Kindia' }, diagnostics: [] },
  ]);
  prisma.vaccination.findMany.mockResolvedValue([{ administreLe: NOV, patient: { prefecture: 'Conakry' } }]);
  prisma.referencement.findMany.mockResolvedValue([{ creeLe: NOV, consultation: { patient: { prefecture: null } } }]);
});

describe("ce que l'export lit", () => {
  it('ni nom, ni identifiant de patient, ni motif, ni constante', async () => {
    await exporterDonnees({ format: 'JSON' });
    const lu = JSON.stringify([
      prisma.consultation.findMany.mock.calls[0][0].select,
      prisma.vaccination.findMany.mock.calls[0][0].select,
      prisma.referencement.findMany.mock.calls[0][0].select,
    ]);
    for (const interdit of ['utilisateur', 'nom', 'prenom', 'idPatient', 'motif', 'constantes', 'id"']) {
      expect(lu).not.toContain(interdit);
    }
  });

  it('la prefecture et la periode filtrent les trois sources', async () => {
    await exporterDonnees({ format: 'JSON', prefecture: 'Kindia', debut: '2026-10-01' });
    expect(prisma.consultation.findMany.mock.calls[0][0].where).toEqual({ consulteeLE: { gte: new Date('2026-10-01') }, patient: { prefecture: 'Kindia' } });
    expect(prisma.vaccination.findMany.mock.calls[0][0].where).toEqual({ administreLe: { gte: new Date('2026-10-01') }, patient: { prefecture: 'Kindia' } });
    expect(prisma.referencement.findMany.mock.calls[0][0].where).toEqual({ creeLe: { gte: new Date('2026-10-01') }, consultation: { patient: { prefecture: 'Kindia' } } });
  });
});

describe('le comptage', () => {
  it('par mois, prefecture et indicateur', async () => {
    const r = await exporterDonnees({ format: 'JSON' });
    expect(r.contenu).toEqual([
      { periode: '202610', prefecture: 'Kindia', indicateur: 'CONSULTATIONS', valeur: 1 },
      { periode: '202611', prefecture: 'Conakry', indicateur: 'CONSULTATIONS', valeur: 2 },
      { periode: '202611', prefecture: 'Conakry', indicateur: 'DIAGNOSTIC:1F40', valeur: 1 },
      { periode: '202611', prefecture: 'Conakry', indicateur: 'DIAGNOSTIC:Fievre typhoide', valeur: 1 },
      { periode: '202611', prefecture: 'Conakry', indicateur: 'VACCINATIONS', valeur: 1 },
      { periode: '202611', prefecture: 'INCONNUE', indicateur: 'REFERENCEMENTS', valeur: 1 },
    ]);
    expect(r.meta).toEqual(expect.objectContaining({ consultations: 3, vaccinations: 1, referencements: 1, lignes: 6 }));
  });

  it('un diagnostic repete dans une consultation ne compte qu une fois', () => {
    const l = agregerExport({
      consultations: [{ date: NOV, prefecture: 'Boke', diagnostics: [{ codeIcd11: 'CA40', libelle: 'a' }, { codeIcd11: 'CA40', libelle: 'b' }] }],
      vaccinations: [], referencements: [],
    });
    expect(l.find((x) => x.indicateur === 'DIAGNOSTIC:CA40')!.valeur).toBe(1);
  });

  it('le code CIM-11 d abord, le libelle a defaut ; le mois au format DHIS2', () => {
    expect(indicateurDiagnostic({ codeIcd11: ' 1F40 ', libelle: 'Paludisme' })).toBe('DIAGNOSTIC:1F40');
    expect(indicateurDiagnostic({ codeIcd11: null, libelle: 'Paludisme' })).toBe('DIAGNOSTIC:Paludisme');
    expect(periodeMensuelle(new Date('2026-01-31T23:00:00Z'))).toBe('202601');
  });
});

describe('les formats', () => {
  it('le CSV ne porte que les chiffres', async () => {
    const r = await exporterDonnees({ format: 'CSV' });
    const csv = r.contenu as string;
    expect(csv.replace(/^﻿/, '').split(/\r?\n/)[0]).toBe('Periode;Prefecture;Indicateur;Valeur');
    expect(csv).toContain('202611;Conakry;CONSULTATIONS;2');
  });

  it('DHIS2 : des valeurs agregees, sans commentaire libre', async () => {
    const r = await exporterDonnees({ format: 'DHIS2' });
    const valeurs = (r.contenu as { dataValues: Record<string, unknown>[] }).dataValues;
    expect(valeurs[0]).toEqual({ dataElement: 'CONSULTATIONS', orgUnit: 'Kindia', period: '202610', value: 1, categoryOptionCombo: 'default' });
    expect(valeurs.every((v) => !('comment' in v))).toBe(true);
  });
});

describe("la periode choisie a l'ecran", () => {
  const maintenant = new Date('2026-11-22T12:00:00Z');
  it('7j, 30j et 3m deviennent une date de debut ; « tout » n en a pas', () => {
    expect(debutDeLaPeriode('7j', maintenant)).toBe('2026-11-15T12:00:00.000Z');
    expect(debutDeLaPeriode('30j', maintenant)).toBe('2026-10-23T12:00:00.000Z');
    expect(debutDeLaPeriode('3m', maintenant)).toBe('2026-08-23T12:00:00.000Z');
    expect(debutDeLaPeriode('all', maintenant)).toBeUndefined();
    expect(debutDeLaPeriode(undefined, maintenant)).toBeUndefined();
  });
});
