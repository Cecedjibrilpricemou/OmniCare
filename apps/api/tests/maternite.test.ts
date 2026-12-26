// A4 (2026-12-26) : la maternite. Dossier de grossesse, visites prenatales, accouchement.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn() },
    patientProfile: { findUnique: jest.fn() },
    episodeSoins: { findFirst: jest.fn() },
    grossesse: { findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    visitePrenatale: { create: jest.fn() },
    naissance: { createMany: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'GR-2026-000001') }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(async () => undefined) }));

import {
  ajouterVisite, alertesDossier, alertesVisite, dossier, enregistrerAccouchement, grossessesEnCours, interrompreGrossesse,
  mesGrossesses, ouvrirGrossesse, semainesAmenorrhee,
} from '../src/services/maternite.service';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M }; patientProfile: { findUnique: M }; episodeSoins: { findFirst: M };
    grossesse: { findFirst: M; findMany: M; findUnique: M; create: M; updateMany: M };
    visitePrenatale: { create: M }; naissance: { createMany: M };
  };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

const sf = { userId: 'u-sf', role: 'SAGE_FEMME' } as unknown as JwtPayload;
const patiente = { userId: 'u-pat', role: 'PATIENT' } as unknown as JwtPayload;
const accueil = { userId: 'u-acc', role: 'AGENT_ACCUEIL' } as unknown as JwtPayload;
const MAINTENANT = new Date('2026-12-26T10:00:00Z');
const DDR = new Date('2026-06-01T00:00:00Z'); // 29 semaines le 26/12

function visite(extra: Record<string, unknown> = {}) {
  return {
    id: 'v-1', rang: 1, faiteLe: new Date('2026-12-01T09:00:00Z'), semaines: 26, poidsKg: 68, tensionSystolique: 120, tensionDiastolique: 70,
    hauteurUterineCm: 26, bcf: 140, observations: 'RAS', prochaineVisite: new Date('2027-01-05T00:00:00Z'),
    par: { prenom: 'Mariama', nom: 'Sow', role: 'SAGE_FEMME' }, ...extra,
  };
}
function ligne(extra: Record<string, unknown> = {}) {
  return {
    id: 'g-1', numero: 'GR-2026-000001', idPatient: 'p-1', idStructure: 's-1', ddr: DDR, termePrevu: new Date('2027-03-08T00:00:00Z'),
    gestite: 2, parite: 1, facteursRisque: null, aRisque: false, statut: 'EN_COURS', closeLe: null, modeAccouchement: null, detailFin: null,
    patient: { id: 'p-1', idUtilisateur: 'u-pat', utilisateur: { prenom: 'Fanta', nom: 'Bah' } },
    structure: { nom: 'Clinique Espoir' },
    ouvertePar: { prenom: 'Mariama', nom: 'Sow', role: 'SAGE_FEMME' }, closePar: null,
    visites: [visite()], naissances: [], ...extra,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 's-1' });
  prisma.patientProfile.findUnique.mockResolvedValue({ id: 'p-1', sexe: 'F' });
  prisma.episodeSoins.findFirst.mockResolvedValue({ id: 'e-1' });
  prisma.grossesse.findFirst.mockResolvedValue(null);
  prisma.grossesse.create.mockResolvedValue({ id: 'g-1' });
  prisma.grossesse.findUnique.mockResolvedValue(ligne());
  prisma.grossesse.updateMany.mockResolvedValue({ count: 1 });
  prisma.visitePrenatale.create.mockResolvedValue({});
  prisma.naissance.createMany.mockResolvedValue({ count: 1 });
});

describe('les calculs', () => {
  it('semaines d amenorrhee revolues', () => {
    expect(semainesAmenorrhee(DDR, MAINTENANT)).toBe(29);
    expect(semainesAmenorrhee(DDR, new Date('2026-05-01T00:00:00Z'))).toBe(0);
  });
  it('alertes d une visite : tension, coeur foetal, terme', () => {
    expect(alertesVisite({ tensionSystolique: 140, tensionDiastolique: 85, bcf: 140, semaines: 30 })).toEqual(['TENSION_ELEVEE']);
    expect(alertesVisite({ tensionSystolique: 120, tensionDiastolique: 90, bcf: 100, semaines: 42 })).toEqual(['TENSION_ELEVEE', 'BCF_ANORMAL', 'TERME_DEPASSE']);
    expect(alertesVisite({ tensionSystolique: null, tensionDiastolique: null, bcf: null, semaines: 20 })).toEqual([]);
  });
  it('alertes du dossier : visite en retard, a risque, terme depasse ; rien une fois clos', () => {
    const g = { statut: 'EN_COURS' as const, aRisque: true, ddr: DDR, visites: [visite({ prochaineVisite: new Date('2026-12-20T00:00:00Z') })] };
    expect(alertesDossier(g, MAINTENANT).sort()).toEqual(['A_RISQUE', 'VISITE_EN_RETARD']);
    expect(alertesDossier({ ...g, aRisque: false, ddr: new Date('2026-03-01T00:00:00Z'), visites: [] }, MAINTENANT)).toEqual(['TERME_DEPASSE']);
    expect(alertesDossier({ ...g, statut: 'ACCOUCHEE' }, MAINTENANT)).toEqual([]);
  });
});

describe('ouvrirGrossesse', () => {
  const dto = { idPatient: 'p-1', ddr: '2026-06-01', gestite: 2, parite: 1 };

  it('ouvre le dossier : terme a 280 jours, numero GR', async () => {
    const v = await ouvrirGrossesse(sf, { ...dto, facteursRisque: '  cesarienne anterieure ', aRisque: true }, MAINTENANT);
    expect(prisma.grossesse.create.mock.calls[0][0].data).toMatchObject({
      numero: 'GR-2026-000001', idPatient: 'p-1', idStructure: 's-1', idOuvertePar: 'u-sf',
      ddr: DDR, termePrevu: new Date('2027-03-08T00:00:00Z'), facteursRisque: 'cesarienne anterieure', aRisque: true,
    });
    expect(v).toMatchObject({ numero: 'GR-2026-000001', semaines: 29, termePrevu: '2027-03-08', peutModifier: true, ouvertePar: 'Mariama Sow' });
  });

  it('refuse : patient homme, jamais venue ici, parite >= gestite, date future ou trop ancienne, dossier deja en cours', async () => {
    prisma.patientProfile.findUnique.mockResolvedValueOnce({ id: 'p-1', sexe: 'M' });
    await expect(ouvrirGrossesse(sf, dto, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    prisma.episodeSoins.findFirst.mockResolvedValueOnce(null);
    await expect(ouvrirGrossesse(sf, dto, MAINTENANT)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(ouvrirGrossesse(sf, { ...dto, parite: 2 }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await expect(ouvrirGrossesse(sf, { ...dto, ddr: '2026-12-27' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await expect(ouvrirGrossesse(sf, { ...dto, ddr: '2025-12-01' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await expect(ouvrirGrossesse(sf, { ...dto, ddr: '2026-02-30' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    prisma.grossesse.findFirst.mockResolvedValueOnce({ numero: 'GR-2026-000009' });
    await expect(ouvrirGrossesse(sf, dto, MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.grossesse.create).not.toHaveBeenCalled();
  });

  it('l accueil n ouvre rien (secret medical)', async () => {
    await expect(ouvrirGrossesse(accueil, dto, MAINTENANT)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('ajouterVisite', () => {
  it('note la visite au rang suivant, avec les semaines ; la patiente est prevenue sans les mesures', async () => {
    await ajouterVisite(sf, 'g-1', { poidsKg: 70, tensionSystolique: 145, tensionDiastolique: 95, bcf: 150, prochaineVisite: '2027-01-09' }, MAINTENANT);
    expect(prisma.visitePrenatale.create.mock.calls[0][0].data).toMatchObject({
      idGrossesse: 'g-1', rang: 2, semaines: 29, tensionSystolique: 145, prochaineVisite: new Date('2027-01-09T00:00:00Z'), idPar: 'u-sf',
    });
    const n = notifierSansBloquer.mock.calls[0][0];
    expect(n).toMatchObject({ idUtilisateur: 'u-pat', type: 'SUIVI_GROSSESSE', lienAction: '/patient/grossesse' });
    expect(JSON.stringify(n)).not.toContain('145');
  });

  it('refuse : rien de note, tension incomplete ou inversee, prochaine visite hors delai, dossier clos', async () => {
    await expect(ajouterVisite(sf, 'g-1', {}, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await expect(ajouterVisite(sf, 'g-1', { tensionSystolique: 120 }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await expect(ajouterVisite(sf, 'g-1', { tensionSystolique: 80, tensionDiastolique: 90 }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await expect(ajouterVisite(sf, 'g-1', { poidsKg: 70, prochaineVisite: '2026-12-26' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await expect(ajouterVisite(sf, 'g-1', { poidsKg: 70, prochaineVisite: '2027-03-30' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    prisma.grossesse.findUnique.mockResolvedValueOnce(ligne({ statut: 'ACCOUCHEE', closeLe: MAINTENANT, modeAccouchement: 'VOIE_BASSE' }));
    await expect(ajouterVisite(sf, 'g-1', { poidsKg: 70 }, MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.visitePrenatale.create).not.toHaveBeenCalled();
  });

  it('deux visites en meme temps : la seconde est refusee proprement', async () => {
    prisma.visitePrenatale.create.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(ajouterVisite(sf, 'g-1', { poidsKg: 70 }, MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
  });

  it('un dossier d un autre etablissement est introuvable', async () => {
    prisma.grossesse.findUnique.mockResolvedValueOnce(ligne({ idStructure: 's-2' }));
    await expect(ajouterVisite(sf, 'g-1', { poidsKg: 70 }, MAINTENANT)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('enregistrerAccouchement et interruption', () => {
  const dto = { le: '2026-12-26T06:30:00Z', mode: 'VOIE_BASSE' as const, naissances: [{ sexe: 'F' as const, poidsGrammes: 3100, apgar1: 8, apgar5: 10, issue: 'VIVANT' as const }] };

  it('clot le dossier et note les enfants dans l ordre', async () => {
    await enregistrerAccouchement(sf, 'g-1', { ...dto, naissances: [...dto.naissances, { sexe: 'M', issue: 'VIVANT' }] }, MAINTENANT);
    expect(prisma.grossesse.updateMany).toHaveBeenCalledWith({
      where: { id: 'g-1', statut: 'EN_COURS' },
      data: { statut: 'ACCOUCHEE', closeLe: new Date('2026-12-26T06:30:00Z'), idClosePar: 'u-sf', modeAccouchement: 'VOIE_BASSE', detailFin: null },
    });
    expect(prisma.naissance.createMany.mock.calls[0][0].data).toEqual([
      { idGrossesse: 'g-1', rang: 1, sexe: 'F', poidsGrammes: 3100, apgar1: 8, apgar5: 10, issue: 'VIVANT' },
      { idGrossesse: 'g-1', rang: 2, sexe: 'M', poidsGrammes: null, apgar1: null, apgar5: null, issue: 'VIVANT' },
    ]);
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ type: 'SUIVI_GROSSESSE' }));
  });

  it('refuse : dans le futur, avant 22 semaines, deja clos entre-temps', async () => {
    await expect(enregistrerAccouchement(sf, 'g-1', { ...dto, le: '2026-12-26T12:00:00Z' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    prisma.grossesse.findUnique.mockResolvedValueOnce(ligne({ ddr: new Date('2026-09-01T00:00:00Z') }));
    await expect(enregistrerAccouchement(sf, 'g-1', dto, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    prisma.grossesse.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(enregistrerAccouchement(sf, 'g-1', dto, MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.naissance.createMany).not.toHaveBeenCalled();
  });

  it('interruption avec motif', async () => {
    await interrompreGrossesse(sf, 'g-1', '  fausse couche a 10 SA ', MAINTENANT);
    expect(prisma.grossesse.updateMany).toHaveBeenCalledWith({
      where: { id: 'g-1', statut: 'EN_COURS' },
      data: { statut: 'INTERROMPUE', closeLe: MAINTENANT, idClosePar: 'u-sf', detailFin: 'fausse couche a 10 SA' },
    });
  });
});

describe('lectures', () => {
  it('les dossiers en cours : ceux qui ont une alerte d abord', async () => {
    prisma.grossesse.findMany.mockResolvedValueOnce([ligne({ id: 'g-calme' }), ligne({ id: 'g-alerte', aRisque: true })]);
    const l = await grossessesEnCours(sf, MAINTENANT);
    expect(prisma.grossesse.findMany.mock.calls[0][0].where).toEqual({ idStructure: 's-1', statut: 'EN_COURS' });
    expect(l.map((g) => g.id)).toEqual(['g-alerte', 'g-calme']);
    expect(l[1]).toMatchObject({ nombreVisites: 1, prochaineVisite: '2027-01-05', semaines: 29 });
  });

  it('le dossier : visites et alertes', async () => {
    prisma.grossesse.findUnique.mockResolvedValueOnce(ligne({ visites: [visite({ tensionSystolique: 150, tensionDiastolique: 95 })] }));
    const v = await dossier(sf, 'g-1', MAINTENANT);
    expect(v.visites[0]).toMatchObject({ rang: 1, par: 'Mariama Sow', alertes: ['TENSION_ELEVEE'] });
    expect(v.alertes).toContain('TENSION_ELEVEE');
  });

  it('la patiente lit les siens, sans pouvoir modifier ; le praticien n y passe pas', async () => {
    prisma.grossesse.findMany.mockResolvedValueOnce([ligne()]);
    const l = await mesGrossesses(patiente, MAINTENANT);
    expect(prisma.grossesse.findMany.mock.calls[0][0].where).toEqual({ patient: { idUtilisateur: 'u-pat' } });
    expect(l[0].peutModifier).toBe(false);
    await expect(mesGrossesses(sf, MAINTENANT)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
