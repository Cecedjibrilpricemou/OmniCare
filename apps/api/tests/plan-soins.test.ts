// Les cliniques, lot 8a : le plan de soins (2026-12-06).
//
// Ce que ce fichier tient :
//   - le medecin ou la sage-femme ecrit le plan ; l'infirmier ne prescrit pas ;
//   - les creneaux : chaque heure du plan, chaque jour, entre le debut et la
//     fin ou l'arret ; en retard une heure apres ;
//   - un creneau se note une fois, fait ou pas fait (avec un motif) ; une
//     prise « si besoin » jamais au-dela du maximum du jour ;
//   - ni l'accueil ni la caisse ne voient le plan ; un metier limite a des
//     services ne voit que ses patients.
jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    sejour: { findFirst: jest.fn(), findMany: jest.fn() },
    medicament: { findUnique: jest.fn() },
    lignePlanSoins: { create: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() },
    administrationSoin: { create: jest.fn(async () => ({ id: 'ad-1' })), count: jest.fn() },
    $transaction: jest.fn(),
  };
  prisma.$transaction.mockImplementation(async (f: (t: unknown) => unknown) => f(prisma));
  return { prisma };
});
jest.mock('../src/services/stock-soins.service', () => ({ consommerALaPrise: jest.fn() }));
jest.mock('../src/services/metiers.service', () => ({ mesPermissions: jest.fn(async () => ({ metier: null, permissions: null, idServices: null })) }));

import { Prisma } from '../src/config/generated/client/client';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';
import { administrer, ajouterLigne, arreterLigne, creneauxEntre, etatCreneau, lirePlan, soinsAFaire } from '../src/services/plan-soins.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const { mesPermissions } = jest.requireMock('../src/services/metiers.service') as { mesPermissions: M };
const { consommerALaPrise } = jest.requireMock('../src/services/stock-soins.service') as { consommerALaPrise: M };

const qui = (role: string, userId = 'u-1') => ({ userId, role, sessionId: 's' }) as never;
const d = (iso: string) => new Date(iso);
const MAINTENANT = d('2026-12-06T09:30:00Z');

const LIGNE = (p: Record<string, unknown> = {}) => ({
  id: 'lp-1', type: 'MEDICAMENT', libelle: 'Paracetamol 500 mg comprime', dose: '1 comprime', voie: 'ORALE', heures: [8, 20], siBesoin: false, maxParJour: null,
  debut: d('2026-12-05T10:00:00Z'), fin: null, idPrescripteur: 'u-med', creeLe: d('2026-12-05T10:00:00Z'), arreteeLe: null, idArreteePar: null, motifArret: null,
  administrations: [] as unknown[],
  ...p,
});
const SEJOUR = (lignes: unknown[] = [LIGNE()]) => ({
  id: 'ho-1', numero: 'HO-1', statut: 'EN_COURS', patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo' } },
  mouvements: [{ codeLit: '101-A', lit: { chambre: { service: { nom: 'Medecine' } } } }], lignesPlan: lignes,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] });
  jest.setSystemTime(MAINTENANT);
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1' });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-med', prenom: 'Dr', nom: 'Bah' }, { id: 'u-inf', prenom: 'Fanta', nom: 'Sow' }]);
  prisma.sejour.findFirst.mockImplementation(async ({ select }: { select: Record<string, unknown> }) => (select['lignesPlan'] ? SEJOUR() : { id: 'ho-1', statut: 'EN_COURS' }));
  prisma.lignePlanSoins.findFirst.mockResolvedValue({ ...LIGNE(), idSejour: 'ho-1', sejour: { statut: 'EN_COURS' } });
  prisma.lignePlanSoins.updateMany.mockResolvedValue({ count: 1 });
  prisma.administrationSoin.count.mockResolvedValue(0);
});
afterEach(() => jest.useRealTimers());

describe('les creneaux', () => {
  it('chaque heure du plan, chaque jour, a partir du debut', () => {
    const l = LIGNE();
    expect(creneauxEntre(l, d('2026-12-05T00:00:00Z'), d('2026-12-07T00:00:00Z')).map((t) => t.toISOString())).toEqual([
      '2026-12-05T20:00:00.000Z', '2026-12-06T08:00:00.000Z', '2026-12-06T20:00:00.000Z',
    ]);
  });

  it('s arretent a la fin prevue ou a l arret ; rien pour une consigne ou un « si besoin »', () => {
    expect(creneauxEntre(LIGNE({ arreteeLe: d('2026-12-06T07:00:00Z') }), d('2026-12-05T00:00:00Z'), d('2026-12-07T00:00:00Z'))).toHaveLength(1);
    expect(creneauxEntre(LIGNE({ fin: d('2026-12-06T09:00:00Z') }), d('2026-12-05T00:00:00Z'), d('2026-12-07T00:00:00Z'))).toHaveLength(2);
    expect(creneauxEntre(LIGNE({ type: 'CONSIGNE', heures: [] }), d('2026-12-05T00:00:00Z'), d('2026-12-07T00:00:00Z'))).toEqual([]);
    expect(creneauxEntre(LIGNE({ siBesoin: true, heures: [] }), d('2026-12-05T00:00:00Z'), d('2026-12-07T00:00:00Z'))).toEqual([]);
  });

  it('en retard une heure apres ; a faire dans l heure ; a venir ensuite', () => {
    expect(etatCreneau(d('2026-12-06T08:00:00Z'), MAINTENANT)).toBe('EN_RETARD');
    expect(etatCreneau(d('2026-12-06T09:00:00Z'), MAINTENANT)).toBe('A_FAIRE');
    expect(etatCreneau(d('2026-12-06T10:00:00Z'), MAINTENANT)).toBe('A_FAIRE');
    expect(etatCreneau(d('2026-12-06T12:00:00Z'), MAINTENANT)).toBe('A_VENIR');
  });
});

describe('ecrire le plan', () => {
  it('le medecin prescrit un medicament : son nom est fige, les heures rangees', async () => {
    prisma.medicament.findUnique.mockResolvedValue({ id: 'm-1', libelle: 'Paracetamol', dosage: '500 mg', forme: 'comprime', categorie: 'MEDICAMENT' });
    await ajouterLigne(qui('MEDECIN', 'u-med'), 'ho-1', { type: 'MEDICAMENT', idMedicament: 'm-1', dose: ' 1  comprime ', voie: 'ORALE', heures: [20, 8, 8], dureeJours: 5 });
    expect(prisma.lignePlanSoins.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      idSejour: 'ho-1', type: 'MEDICAMENT', idMedicament: 'm-1', libelle: 'Paracetamol 500 mg comprime', dose: '1 comprime', voie: 'ORALE',
      heures: [8, 20], siBesoin: false, maxParJour: null, idPrescripteur: 'u-med', fin: new Date(MAINTENANT.getTime() + 5 * 86_400_000),
    }) });
  });

  it('l infirmier ne prescrit pas ; l accueil et la caisse non plus', async () => {
    for (const role of ['INFIRMIER', 'AGENT_ACCUEIL', 'CAISSIER']) {
      await expect(ajouterLigne(qui(role), 'ho-1', { type: 'SOIN', libelle: 'Pansement', heures: [8] })).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(prisma.lignePlanSoins.create).not.toHaveBeenCalled();
  });

  it('ce qu une ligne doit porter, selon sa sorte', async () => {
    prisma.medicament.findUnique.mockResolvedValue({ id: 'm-1', libelle: 'Paracetamol', dosage: null, forme: null, categorie: 'MEDICAMENT' });
    const med = qui('MEDECIN');
    await expect(ajouterLigne(med, 'ho-1', { type: 'MEDICAMENT', idMedicament: 'm-1', voie: 'ORALE', heures: [8] })).rejects.toThrow(/dose/);
    await expect(ajouterLigne(med, 'ho-1', { type: 'MEDICAMENT', idMedicament: 'm-1', dose: '1', voie: 'ORALE' })).rejects.toThrow(/au moins une heure/);
    await expect(ajouterLigne(med, 'ho-1', { type: 'SOIN', libelle: 'Antalgique si douleur', siBesoin: true })).rejects.toThrow(/au plus par jour/);
    await expect(ajouterLigne(med, 'ho-1', { type: 'CONSIGNE', libelle: 'A jeun', heures: [8] })).rejects.toBeInstanceOf(ValidationError);
    prisma.medicament.findUnique.mockResolvedValueOnce({ id: 'm-2', libelle: 'Lait', categorie: 'NUTRITION' });
    await expect(ajouterLigne(med, 'ho-1', { type: 'MEDICAMENT', idMedicament: 'm-2', dose: '1', voie: 'ORALE', heures: [8] })).rejects.toThrow(/pas un medicament/);
    await ajouterLigne(med, 'ho-1', { type: 'CONSIGNE', libelle: ' A jeun  apres minuit ' });
    expect(prisma.lignePlanSoins.create).toHaveBeenCalledWith({ data: expect.objectContaining({ type: 'CONSIGNE', libelle: 'A jeun apres minuit', heures: [], dose: null, voie: null }) });
  });

  it('une hospitalisation terminee ne change plus', async () => {
    prisma.sejour.findFirst.mockResolvedValueOnce({ id: 'ho-1', statut: 'TERMINE' });
    await expect(ajouterLigne(qui('MEDECIN'), 'ho-1', { type: 'SOIN', libelle: 'Pansement', heures: [8] })).rejects.toBeInstanceOf(ConflictError);
  });

  it('une ligne s arrete avec un motif, une seule fois', async () => {
    await arreterLigne(qui('SAGE_FEMME', 'u-sf'), 'lp-1', { motif: ' plus de fievre ' });
    expect(prisma.lignePlanSoins.updateMany).toHaveBeenCalledWith({
      where: { id: 'lp-1', arreteeLe: null }, data: { arreteeLe: MAINTENANT, idArreteePar: 'u-sf', motifArret: 'plus de fievre' },
    });
    prisma.lignePlanSoins.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(arreterLigne(qui('MEDECIN'), 'lp-1', { motif: 'doublon' })).rejects.toThrow(/deja arretee/);
    await expect(arreterLigne(qui('INFIRMIER'), 'lp-1', { motif: 'doublon' })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('noter les soins', () => {
  it('l infirmier note un creneau du plan, fait', async () => {
    await administrer(qui('INFIRMIER', 'u-inf'), 'lp-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'FAIT' });
    expect(prisma.administrationSoin.create).toHaveBeenCalledWith({ data: {
      idLigne: 'lp-1', prevueLe: d('2026-12-06T08:00:00Z'), statut: 'FAIT', faiteLe: MAINTENANT, motif: null, idAuteur: 'u-inf',
    }, select: { id: true } });
  });

  // Lot 9b : un medicament de la clinique donne sort du stock et va sur la facture.
  it('fait : le medicament de la clinique est consomme ; pas fait ou apporte par le patient : rien', async () => {
    const SEJ = { statut: 'EN_COURS', idEpisode: 'ep-1', idStructure: 'st-1', idPatient: 'p-1' };
    prisma.lignePlanSoins.findFirst.mockResolvedValue({ ...LIGNE({ quantiteParPrise: 2, apporteParPatient: false }), idMedicament: 'm-1', idSejour: 'ho-1', sejour: SEJ });
    await administrer(qui('INFIRMIER', 'u-inf'), 'lp-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'FAIT' });
    expect(consommerALaPrise).toHaveBeenCalledWith(prisma, {
      idAdministration: 'ad-1', ligne: { libelle: 'Paracetamol 500 mg comprime', idMedicament: 'm-1', quantiteParPrise: 2 },
      sejour: SEJ, idUtilisateur: 'u-inf', maintenant: MAINTENANT,
    });
    consommerALaPrise.mockClear();
    await administrer(qui('INFIRMIER', 'u-inf'), 'lp-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'NON_FAIT', motif: 'patient au bloc' });
    prisma.lignePlanSoins.findFirst.mockResolvedValue({ ...LIGNE({ quantiteParPrise: 1, apporteParPatient: true }), idMedicament: 'm-1', idSejour: 'ho-1', sejour: SEJ });
    await administrer(qui('INFIRMIER', 'u-inf'), 'lp-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'FAIT' });
    expect(consommerALaPrise).not.toHaveBeenCalled();
  });

  it('pas un creneau hors du plan, ni trop en avance ; pas fait = un motif', async () => {
    const inf = qui('INFIRMIER');
    await expect(administrer(inf, 'lp-1', { prevueLe: '2026-12-06T09:00:00.000Z', statut: 'FAIT' })).rejects.toThrow(/pas dans le plan/);
    await expect(administrer(inf, 'lp-1', { prevueLe: '2026-12-06T20:00:00.000Z', statut: 'FAIT' })).rejects.toThrow(/trop loin/);
    await expect(administrer(inf, 'lp-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'NON_FAIT' })).rejects.toThrow(/pourquoi/);
    await administrer(inf, 'lp-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'NON_FAIT', motif: 'refus du patient' });
    expect(prisma.administrationSoin.create).toHaveBeenCalledTimes(1);
  });

  it('un creneau se note une seule fois', async () => {
    prisma.administrationSoin.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'x' }));
    await expect(administrer(qui('INFIRMIER'), 'lp-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'FAIT' })).rejects.toThrow(/deja note/);
  });

  it('« si besoin » : sans creneau, jamais au-dela du maximum du jour', async () => {
    prisma.lignePlanSoins.findFirst.mockResolvedValue({ ...LIGNE({ siBesoin: true, heures: [], maxParJour: 3 }), idSejour: 'ho-1', sejour: { statut: 'EN_COURS' } });
    await administrer(qui('INFIRMIER'), 'lp-1', { statut: 'FAIT' });
    expect(prisma.administrationSoin.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ prevueLe: null, statut: 'FAIT' }) }));
    prisma.administrationSoin.count.mockResolvedValueOnce(3);
    await expect(administrer(qui('INFIRMIER'), 'lp-1', { statut: 'FAIT' })).rejects.toThrow(/maximum/);
    await expect(administrer(qui('INFIRMIER'), 'lp-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'FAIT' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('une consigne ne se coche pas ; l accueil ne note rien', async () => {
    prisma.lignePlanSoins.findFirst.mockResolvedValueOnce({ ...LIGNE({ type: 'CONSIGNE', heures: [] }), idSejour: 'ho-1', sejour: { statut: 'EN_COURS' } });
    await expect(administrer(qui('INFIRMIER'), 'lp-1', { statut: 'FAIT' })).rejects.toThrow(/consigne/);
    await expect(administrer(qui('AGENT_ACCUEIL'), 'lp-1', { statut: 'FAIT' })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('lire le plan', () => {
  it('les creneaux du jour : fait, en retard, a venir ; l infirmier ne prescrit pas', async () => {
    prisma.sejour.findFirst.mockResolvedValue(SEJOUR([LIGNE({ administrations: [
      { prevueLe: d('2026-12-05T20:00:00Z'), statut: 'FAIT', faiteLe: d('2026-12-05T20:10:00Z'), motif: null, idAuteur: 'u-inf' },
    ] })]));
    const vue = await lirePlan(qui('INFIRMIER'), 'ho-1');
    expect(vue.peutPrescrire).toBe(false);
    expect(vue.sejour.lit).toBe('101-A');
    expect(vue.lignes[0]!.creneaux.map((c) => [c.prevueLe, c.etat, c.par])).toEqual([
      ['2026-12-05T20:00:00.000Z', 'FAIT', 'Fanta Sow'],
      ['2026-12-06T08:00:00.000Z', 'EN_RETARD', null],
      ['2026-12-06T20:00:00.000Z', 'A_VENIR', null],
    ]);
    expect(vue.lignes[0]!.prescripteur).toBe('Dr Bah');
  });

  it('la caisse ne lit pas le plan', async () => {
    await expect(lirePlan(qui('CAISSIER'), 'ho-1')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(lirePlan(qui('ADMIN_STRUCTURE'), 'ho-1')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('un metier limite a des services ne voit que ses patients', async () => {
    mesPermissions.mockResolvedValueOnce({ metier: { id: 'mt-1', nom: 'Infirmier maternite' }, permissions: [], idServices: ['svc-mat'] });
    await lirePlan(qui('INFIRMIER'), 'ho-1');
    expect(prisma.sejour.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'ho-1', idStructure: 'cl-1', OR: expect.any(Array) }),
    }));
  });
});

describe('les soins a faire', () => {
  it('patient par patient : ce qui n est pas note, les retards d abord', async () => {
    prisma.sejour.findMany.mockResolvedValue([
      { ...SEJOUR([LIGNE({ administrations: [{ prevueLe: d('2026-12-05T20:00:00Z') }] })]), id: 'ho-1' },
      { ...SEJOUR([LIGNE({ id: 'lp-2', heures: [10], debut: d('2026-12-06T09:00:00Z'), administrations: [] })]), id: 'ho-2' },
    ]);
    const liste = await soinsAFaire(qui('INFIRMIER'));
    expect(liste.map((s) => [s.idSejour, s.aFaire.map((f) => [f.prevueLe, f.etat])])).toEqual([
      ['ho-1', [['2026-12-06T08:00:00.000Z', 'EN_RETARD']]],
      ['ho-2', [['2026-12-06T10:00:00.000Z', 'A_FAIRE']]],
    ]);
  });
});
