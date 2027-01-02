// Seconde chance (2026-12-31) : une seance en ligne payee et manquee une
// premiere fois se refait une fois, sans payer.
//
// Ce que ce fichier tient :
//   - payee et manquee une premiere fois : « Absent », pas de remboursement
//     tout de suite, une seconde chance de 7 jours ; e-mail + notification ;
//   - non payee, ou deja offerte une fois : la regle d'absence comme avant ;
//   - le patient donne 1 a 3 creneaux (jour + moment, jamais de texte libre),
//     dans les 30 jours, une seule fois, avant la limite ;
//   - la fenetre de l'espace patient se note vue une seule fois ;
//   - sans creneaux a temps : la regle d'absence de la clinique s'applique ;
//   - l'accueil reprogramme, sans nouvelle facture ; la seance la montre ;
//   - le journal d'audit ne garde aucun texte medical.
import {
  demanderSecondeChance, expirerSecondesChances, marquerAbsents, marquerSecondeChanceVue,
} from '../src/services/annulations-teleconsultation.service';
import { reprogrammerSeance, seancesAVenir } from '../src/services/teleconsultation-accueil.service';
import { vueSeance } from '../src/services/seance-teleconsultation';
import { secondeChanceSchema } from '../src/validators/api.schemas';
import type { JwtPayload } from '../src/types/auth.types';
import { ConflictError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    rendezVous: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    remboursementSeance: { create: jest.fn() },
    factureVisite: { updateMany: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn();
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/realtime/rendez-vous.events', () => ({ diffuserRendezVous: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(), envoyerSmsSimule: jest.fn() }));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerCourrielTeleconsultation: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findMany: M };
    rendezVous: { findUnique: M; findFirst: M; findMany: M; updateMany: M };
    remboursementSeance: { create: M };
    factureVisite: { updateMany: M };
    journalAudit: { create: M };
    $transaction: M;
  };
};
const { notifierSansBloquer, envoyerSmsSimule } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M; envoyerSmsSimule: M };
const { prochainNumero } = jest.requireMock('../src/services/numero.service') as { prochainNumero: M };
const { envoyerCourrielTeleconsultation } = jest.requireMock('../src/services/email.service') as { envoyerCourrielTeleconsultation: M };

const agent: JwtPayload = { userId: 'agent-1', role: 'AGENT_ACCUEIL' } as JwtPayload;

const HEURE = new Date('2026-12-20T10:00:00Z');
const apres = (minutes: number) => new Date(HEURE.getTime() + minutes * 60_000);
const ABSENT_LE = apres(16);
const jours = (j: number, minutes = 0) => new Date(ABSENT_LE.getTime() + j * 86_400_000 + minutes * 60_000);

type Options = {
  statut?: string; paye?: number; pourcent?: number; absentLe?: Date | null;
  secondeChanceJusquA?: Date | null; secondeChanceDemandeeLe?: Date | null; creneauxSecondeChance?: unknown;
  secondeChanceVueLe?: Date | null; secondeChanceUtiliseeLe?: Date | null; secondeChanceExpireeLe?: Date | null;
  remboursements?: { numero: string; raison: string; montantGnf: number; statut: string; rembourseLe: Date | null }[];
};

const seance = (o: Options = {}) => ({
  id: 'rdv-1', prevuLe: HEURE, dureeMinutes: 20, statut: o.statut ?? 'PLANIFIE', mode: 'EN_LIGNE', modifieLe: new Date('2026-12-12T09:00:00Z'),
  entreSalleLe: null, dansLaSalle: false, presenceConfirmeeLe: null,
  seanceDebutLe: null, seanceFinLe: null, interrompueLe: null, raisonInterruption: null,
  delaiAnnulationHeures: 2, remboursementTardifPourcent: o.pourcent ?? 0,
  annuleeLe: null, idAnnuleePar: null, origineAnnulation: null, motifAnnulation: null,
  choixPatient: null, choixLe: null, autreHeureDemandeeLe: null, absentLe: o.absentLe ?? null,
  secondeChanceJusquA: o.secondeChanceJusquA ?? null,
  secondeChanceDemandeeLe: o.secondeChanceDemandeeLe ?? null,
  creneauxSecondeChance: o.creneauxSecondeChance ?? null,
  secondeChanceVueLe: o.secondeChanceVueLe ?? null,
  secondeChanceUtiliseeLe: o.secondeChanceUtiliseeLe ?? null,
  secondeChanceExpireeLe: o.secondeChanceExpireeLe ?? null,
  remboursements: o.remboursements ?? [],
  idMedecin: 'med-1', idEpisode: 'ep-1',
  medecin: { id: 'med-1', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
  patient: { id: 'pat-1', utilisateur: { id: 'u-pat', prenom: 'Aissatou', nom: 'Bah', email: 'a@exemple.gn', langue: 'fr' } },
  episode: {
    idStructure: 'struct-A',
    factureVisite: {
      id: 'fv-1', statut: 'OUVERTE', totalGnf: 150_000, remiseGnf: 0, payeGnf: o.paye ?? 150_000, partAssureurGnf: 0,
      encaissements: (o.paye ?? 150_000) > 0 ? [{ statut: 'CONFIRME', referenceTransaction: 'CCP-REF-1', numeroPayeur: '620000001' }] : [],
    },
  },
});

/** Absente, seconde chance ouverte jusqu'a J+7. */
const offerte = (o: Options = {}) => seance({ statut: 'ABSENT', absentLe: ABSENT_LE, secondeChanceJusquA: jours(7), ...o });

const auditDe = (action: string) => prisma.journalAudit.create.mock.calls.map((c) => c[0].data).find((d) => d.action === action);

const CRENEAUX = [{ date: '2026-12-23', moment: 'MATIN' }, { date: '2026-12-24', moment: 'SOIR' }];

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });
  prisma.remboursementSeance.create.mockImplementation(async ({ data }) => ({ id: 'rs-1', numero: data.numero, montantGnf: data.montantGnf }));
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'agent-1' }]);
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });
  prochainNumero.mockResolvedValue('RS-2026-000001');
});

// ── L'absence ────────────────────────────────────────────────────────

describe('payee et manquee une premiere fois', () => {
  beforeEach(() => prisma.rendezVous.findMany.mockResolvedValue([{ id: 'rdv-1' }]));

  it('Absent, seconde chance de 7 jours, et pas de remboursement tout de suite', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ pourcent: 20 }));
    expect(await marquerAbsents(ABSENT_LE)).toBe(1);
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'PLANIFIE', entreSalleLe: null },
      data: { statut: 'ABSENT', absentLe: ABSENT_LE, dansLaSalle: false, secondeChanceJusquA: jours(7) },
    });
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
    expect(auditDe('TELECONSULTATION_ABSENT').metadonnees).toMatchObject({
      automatique: true, secondeChanceJusquA: jours(7).toISOString(), remboursement: null,
    });
  });

  it('le patient le sait par e-mail et dans son espace ; l accueil est prevenu ; jamais de SMS', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await marquerAbsents(ABSENT_LE);
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'SECONDE_CHANCE', destinataire: 'a@exemple.gn' }));
    expect(envoyerCourrielTeleconsultation).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'ABSENT' }));
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'u-pat', lienAction: '/patient/rendez-vous', contenu: expect.stringContaining('une fois, sans payer'),
    }));
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'agent-1', contenu: expect.stringContaining('seconde chance') }));
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  it('non payee : la regle d avant, sans seconde chance (rien n est perdu)', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ paye: 0 }));
    await marquerAbsents(ABSENT_LE);
    expect(prisma.rendezVous.updateMany.mock.calls[0][0].data).toEqual({ statut: 'ABSENT', absentLe: ABSENT_LE, dansLaSalle: false });
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'ABSENT' }));
  });

  it('manquee une seconde fois : pas de nouvelle chance, le pourcentage de la clinique', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({
      pourcent: 20, secondeChanceJusquA: jours(-2), secondeChanceDemandeeLe: jours(-3), secondeChanceUtiliseeLe: jours(-3),
    }));
    await marquerAbsents(ABSENT_LE);
    expect(prisma.rendezVous.updateMany.mock.calls[0][0].data).toEqual({ statut: 'ABSENT', absentLe: ABSENT_LE, dansLaSalle: false });
    expect(prisma.remboursementSeance.create.mock.calls[0][0].data).toMatchObject({ raison: 'ABSENCE', pourcentage: 20, montantGnf: 30_000 });
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'ABSENT' }));
  });
});

// ── Le patient donne ses disponibilites ──────────────────────────────

describe('le patient donne ses disponibilites', () => {
  const maintenant = jours(1);

  it('1 a 3 creneaux : notes, la fenetre est vue, l accueil les recoit', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte());
    await demanderSecondeChance('u-pat', 'rdv-1', { creneaux: CRENEAUX as never }, maintenant);
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'ABSENT', secondeChanceDemandeeLe: null, secondeChanceExpireeLe: null, secondeChanceJusquA: { gte: maintenant } },
      data: { secondeChanceDemandeeLe: maintenant, creneauxSecondeChance: CRENEAUX, secondeChanceVueLe: maintenant },
    });
    const audit = auditDe('TELECONSULTATION_SECONDE_CHANCE_DEMANDEE');
    expect(audit.metadonnees).toMatchObject({ creneaux: CRENEAUX });
    expect(JSON.stringify(audit)).not.toMatch(/Aissatou|Bah/);
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'agent-1', lienAction: '/hopital/teleconsultations', contenu: expect.stringContaining('sans nouveau paiement'),
    }));
  });

  it('une fenetre deja vue garde sa date', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ secondeChanceVueLe: jours(0, 30) }));
    await demanderSecondeChance('u-pat', 'rdv-1', { creneaux: CRENEAUX as never }, maintenant);
    expect(prisma.rendezVous.updateMany.mock.calls[0][0].data.secondeChanceVueLe).toEqual(jours(0, 30));
  });

  it('refuse apres la limite, deux fois, une seance pas absente ou sans seconde chance', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte());
    await expect(demanderSecondeChance('u-pat', 'rdv-1', { creneaux: CRENEAUX as never }, jours(7, 1))).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ secondeChanceDemandeeLe: jours(0) }));
    await expect(demanderSecondeChance('u-pat', 'rdv-1', { creneaux: CRENEAUX as never }, maintenant)).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ secondeChanceExpireeLe: jours(0) }));
    await expect(demanderSecondeChance('u-pat', 'rdv-1', { creneaux: CRENEAUX as never }, maintenant)).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'ABSENT', absentLe: ABSENT_LE }));
    await expect(demanderSecondeChance('u-pat', 'rdv-1', { creneaux: CRENEAUX as never }, maintenant)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('refuse un jour passe, au-dela de 30 jours, en double, ou une date qui n existe pas', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte());
    const essai = (creneaux: unknown) => demanderSecondeChance('u-pat', 'rdv-1', { creneaux: creneaux as never }, maintenant);
    await expect(essai([{ date: '2026-12-20', moment: 'MATIN' }])).rejects.toBeInstanceOf(ValidationError);
    await expect(essai([{ date: '2027-01-22', moment: 'MATIN' }])).rejects.toBeInstanceOf(ValidationError);
    await expect(essai([CRENEAUX[0], CRENEAUX[0]])).rejects.toBeInstanceOf(ValidationError);
    await expect(essai([{ date: '2026-02-30', moment: 'MATIN' }])).rejects.toBeInstanceOf(ValidationError);
    // Le jour meme compte.
    await expect(essai([{ date: '2026-12-21', moment: 'SOIR' }])).resolves.toBeDefined();
  });

  it('la seance d un autre patient est introuvable', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte());
    await expect(demanderSecondeChance('u-autre', 'rdv-1', { creneaux: CRENEAUX as never }, maintenant)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('le schema : 1 a 3 creneaux, jour AAAA-MM-JJ, moment de la liste, rien d autre', () => {
    expect(secondeChanceSchema.safeParse({ creneaux: CRENEAUX }).success).toBe(true);
    expect(secondeChanceSchema.safeParse({ creneaux: [] }).success).toBe(false);
    expect(secondeChanceSchema.safeParse({ creneaux: [...CRENEAUX, CRENEAUX[0], CRENEAUX[1]] }).success).toBe(false);
    expect(secondeChanceSchema.safeParse({ creneaux: [{ date: '23/12/2026', moment: 'MATIN' }] }).success).toBe(false);
    expect(secondeChanceSchema.safeParse({ creneaux: [{ date: '2026-12-23', moment: 'NUIT' }] }).success).toBe(false);
    expect(secondeChanceSchema.safeParse({ creneaux: [{ ...CRENEAUX[0], note: 'fievre' }] }).success).toBe(false);
    expect(secondeChanceSchema.safeParse({ creneaux: CRENEAUX, motif: 'x' }).success).toBe(false);
  });
});

describe('la fenetre de l espace patient s ouvre une seule fois', () => {
  it('la premiere fois : notee vue', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte());
    await marquerSecondeChanceVue('u-pat', 'rdv-1', jours(1));
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', secondeChanceJusquA: { not: null }, secondeChanceVueLe: null }, data: { secondeChanceVueLe: jours(1) },
    });
  });

  it('deja vue, ou jamais offerte : rien ne change', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ secondeChanceVueLe: jours(0) }));
    await marquerSecondeChanceVue('u-pat', 'rdv-1', jours(1));
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await marquerSecondeChanceVue('u-pat', 'rdv-1', jours(1));
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });
});

// ── Sans disponibilites a temps ──────────────────────────────────────

describe('sans disponibilites en 7 jours', () => {
  beforeEach(() => prisma.rendezVous.findMany.mockResolvedValue([{ id: 'rdv-1' }]));

  it('la seconde chance expire, la regle d absence de la clinique s applique', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ pourcent: 20 }));
    expect(await expirerSecondesChances(jours(7, 1))).toBe(1);
    expect(prisma.rendezVous.findMany.mock.calls[0][0].where).toEqual({
      mode: 'EN_LIGNE', statut: 'ABSENT', secondeChanceJusquA: { lt: jours(7, 1) },
      secondeChanceDemandeeLe: null, secondeChanceExpireeLe: null,
    });
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'ABSENT', secondeChanceDemandeeLe: null, secondeChanceExpireeLe: null },
      data: { secondeChanceExpireeLe: jours(7, 1) },
    });
    expect(prisma.remboursementSeance.create.mock.calls[0][0].data).toMatchObject({ raison: 'ABSENCE', pourcentage: 20, montantGnf: 30_000 });
    expect(auditDe('TELECONSULTATION_SECONDE_CHANCE_EXPIREE').metadonnees).toMatchObject({ automatique: true, pourcentage: 20 });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-pat' }));
  });

  it('pas avant la limite, ni si le patient a repondu', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte());
    expect(await expirerSecondesChances(jours(7))).toBe(0);
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ secondeChanceDemandeeLe: jours(1) }));
    expect(await expirerSecondesChances(jours(8))).toBe(0);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('le patient repond au meme moment : un seul gagnant, pas de remboursement', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ pourcent: 20 }));
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });
    expect(await expirerSecondesChances(jours(8))).toBe(0);
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
  });
});

// ── L'accueil reprogramme ────────────────────────────────────────────

describe('l accueil reprogramme la seconde chance, sans nouveau paiement', () => {
  const nouvelle = () => ({ prevuLe: new Date(Date.now() + 5 * 86_400_000).toISOString() });
  beforeEach(() => prisma.rendezVous.findFirst.mockResolvedValue(null));

  it('avec les creneaux du patient : la seance redevient planifiee, la seconde chance est utilisee', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ secondeChanceDemandeeLe: jours(1), creneauxSecondeChance: CRENEAUX }));
    await reprogrammerSeance(agent, 'rdv-1', nouvelle());
    const appel = prisma.rendezVous.updateMany.mock.calls[0][0];
    expect(appel.where).toMatchObject({ id: 'rdv-1', statut: 'ABSENT' });
    expect(appel.data).toMatchObject({ statut: 'PLANIFIE', absentLe: null, secondeChanceUtiliseeLe: expect.any(Date) });
    expect(auditDe('TELECONSULTATION_REPROGRAMMEE').metadonnees).toMatchObject({ raison: 'SECONDE_CHANCE', sansNouvelleFacture: true });
  });

  it('refuse sans creneaux, apres expiration, ou deja utilisee', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(offerte());
    await expect(reprogrammerSeance(agent, 'rdv-1', nouvelle())).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ secondeChanceDemandeeLe: jours(1), secondeChanceExpireeLe: jours(8) }));
    await expect(reprogrammerSeance(agent, 'rdv-1', nouvelle())).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(offerte({ secondeChanceDemandeeLe: jours(1), secondeChanceUtiliseeLe: jours(2) }));
    await expect(reprogrammerSeance(agent, 'rdv-1', nouvelle())).rejects.toBeInstanceOf(ConflictError);
  });

  it('la liste de l accueil garde une seconde chance a reprogrammer, meme ancienne', async () => {
    prisma.rendezVous.findMany.mockResolvedValue([]);
    await seancesAVenir(agent);
    expect(prisma.rendezVous.findMany.mock.calls[0][0].where.OR).toContainEqual({
      statut: 'ABSENT', secondeChanceDemandeeLe: { not: null }, secondeChanceUtiliseeLe: null, secondeChanceExpireeLe: null,
    });
  });
});

// ── La vue ───────────────────────────────────────────────────────────

describe('la vue de la seance', () => {
  it('jamais offerte : nulle', () => {
    expect(vueSeance(seance(), null).secondeChance).toBeNull();
  });

  it('offerte : ouverte avant la limite, fermee apres, ou une fois les creneaux donnes', () => {
    const s = offerte({ secondeChanceVueLe: jours(0, 5) });
    expect(vueSeance(s, null, jours(1)).secondeChance).toEqual({
      jusquA: jours(7).toISOString(), ouverte: true, demandeeLe: null, creneaux: [],
      vueLe: jours(0, 5).toISOString(), utiliseeLe: null, expireeLe: null,
    });
    expect(vueSeance(s, null, jours(7, 1)).secondeChance!.ouverte).toBe(false);
    const donnee = vueSeance(offerte({ secondeChanceDemandeeLe: jours(1), creneauxSecondeChance: CRENEAUX }), null, jours(2)).secondeChance!;
    expect(donnee.ouverte).toBe(false);
    expect(donnee.creneaux).toEqual(CRENEAUX);
  });
});
