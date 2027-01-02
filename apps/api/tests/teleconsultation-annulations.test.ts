// Lot T6 (2026-12-12) : absences, retards et annulations des seances en ligne.
//
// Ce que ce fichier tient :
//   - le patient annule jusqu'a l'heure : dans le delai fige sur la seance,
//     tout est rendu ; apres, le pourcentage de la clinique (0 % par defaut) ;
//   - avant le delai, il demande une autre heure ; il ne deplace jamais ;
//   - la clinique annule avec un motif de la liste ; le patient qui avait paye
//     choisit remboursement entier ou nouvelle heure sans payer ;
//   - absent a H+15 sans etre entre : « Absent », pourcentage de la clinique ;
//     jamais tant qu'un paiement attend l'operateur ;
//   - annulee par la clinique, payee, sans choix en 7 jours : remboursement
//     entier automatique, au journal (automatique: true) ;
//   - le remboursement va a l'administration de la plateforme, jamais plus
//     que ce qui a ete paye ; elle le marque fait ;
//   - l'accueil reprogramme une autre heure demandee ou un report choisi ;
//   - le journal d'audit ne garde aucun texte medical.
import {
  annulerParClinique, annulerParPatient, choisirApresAnnulation, demanderAutreHeure, listerRemboursements,
  marquerAbsents, marquerRembourse, montantARendre, prevenirPaiementTardif, rembourserSansChoix, traiterPaiementTardif,
} from '../src/services/annulations-teleconsultation.service';
import { definirReglesTeleconsultation } from '../src/services/regles-teleconsultation.service';
import { reprogrammerSeance } from '../src/services/teleconsultation-accueil.service';
import { mesFacturesVisite } from '../src/services/paiement-visite.service';
import { annulerSeanceCliniqueSchema, marquerRembourseSchema, reglesTeleconsultationSchema } from '../src/validators/api.schemas';
import type { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    patientProfile: { findUnique: jest.fn() },
    rendezVous: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    remboursementSeance: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    encaissementVisite: { findUnique: jest.fn(), findFirst: jest.fn() },
    factureVisite: { updateMany: jest.fn(), findMany: jest.fn() },
    reglesTeleconsultation: { findUnique: jest.fn(), upsert: jest.fn() },
    acteTarife: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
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
jest.mock('../src/services/facture-visite.service', () => ({ facturerConsultation: jest.fn(), actualiserNuits: jest.fn() }));
jest.mock('../src/services/parametres.service', () => {
  const vrai = jest.requireActual('../src/services/parametres.service');
  return { ...vrai, getValeursParametres: jest.fn(), getIdentitePlateforme: jest.fn() };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findMany: M };
    patientProfile: { findUnique: M };
    rendezVous: { findUnique: M; findFirst: M; findMany: M; updateMany: M };
    remboursementSeance: { create: M; findUnique: M; findMany: M; updateMany: M };
    encaissementVisite: { findUnique: M; findFirst: M };
    factureVisite: { updateMany: M; findMany: M };
    reglesTeleconsultation: { findUnique: M; upsert: M };
    acteTarife: { findFirst: M; findMany: M; count: M; updateMany: M };
    journalAudit: { create: M };
    $transaction: M;
  };
};
const { notifierSansBloquer, envoyerSmsSimule } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M; envoyerSmsSimule: M };
const { prochainNumero } = jest.requireMock('../src/services/numero.service') as { prochainNumero: M };
const { envoyerCourrielTeleconsultation } = jest.requireMock('../src/services/email.service') as { envoyerCourrielTeleconsultation: M };
const { getValeursParametres } = jest.requireMock('../src/services/parametres.service') as { getValeursParametres: M };

const agent: JwtPayload = { userId: 'agent-1', role: 'AGENT_ACCUEIL' } as JwtPayload;
const medecin: JwtPayload = { userId: 'med-1', role: 'MEDECIN' } as JwtPayload;
const superAdmin: JwtPayload = { userId: 'sup', role: 'SUPER_ADMIN' } as JwtPayload;
const adminNational: JwtPayload = { userId: 'adm-n', role: 'ADMIN_NATIONAL' } as JwtPayload;

const HEURE = new Date('2026-12-20T10:00:00Z');
const avant = (minutes: number) => new Date(HEURE.getTime() - minutes * 60_000);
const apres = (minutes: number) => new Date(HEURE.getTime() + minutes * 60_000);

type Options = {
  statut?: string; paye?: number; enAttente?: boolean; delai?: number | null; pourcent?: number | null;
  structure?: string; email?: string | null; entreSalleLe?: Date | null; seanceDebutLe?: Date | null;
  origineAnnulation?: string | null; choixPatient?: string | null; autreHeureDemandeeLe?: Date | null; factureStatut?: string;
  annuleeLe?: Date | null; remboursements?: { numero: string; raison: string; montantGnf: number; statut: string; rembourseLe: Date | null }[];
};

const seance = (o: Options = {}) => ({
  id: 'rdv-1', prevuLe: HEURE, dureeMinutes: 20, statut: o.statut ?? 'PLANIFIE', mode: 'EN_LIGNE', modifieLe: new Date('2026-12-12T09:00:00Z'),
  entreSalleLe: o.entreSalleLe ?? null, dansLaSalle: false, presenceConfirmeeLe: null,
  seanceDebutLe: o.seanceDebutLe ?? null, seanceFinLe: null, interrompueLe: null, raisonInterruption: null,
  delaiAnnulationHeures: o.delai === undefined ? 2 : o.delai,
  remboursementTardifPourcent: o.pourcent === undefined ? 0 : o.pourcent,
  annuleeLe: o.annuleeLe ?? null, idAnnuleePar: o.annuleeLe ? 'agent-1' : null,
  origineAnnulation: o.origineAnnulation ?? null, motifAnnulation: null,
  choixPatient: o.choixPatient ?? null, choixLe: null, autreHeureDemandeeLe: o.autreHeureDemandeeLe ?? null, absentLe: null,
  remboursements: o.remboursements ?? [],
  idMedecin: 'med-1', idEpisode: 'ep-1',
  medecin: { id: 'med-1', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
  patient: { id: 'pat-1', utilisateur: { id: 'u-pat', prenom: 'Aissatou', nom: 'Bah', email: o.email === undefined ? 'a@exemple.gn' : o.email, langue: 'fr' } },
  episode: {
    idStructure: o.structure ?? 'struct-A',
    factureVisite: {
      id: 'fv-1', statut: o.factureStatut ?? 'OUVERTE', totalGnf: 150_000, remiseGnf: 0, payeGnf: o.paye ?? 150_000, partAssureurGnf: 0,
      encaissements: [
        ...(o.enAttente ? [{ statut: 'EN_ATTENTE', referenceTransaction: null, numeroPayeur: '620000002' }] : []),
        ...((o.paye ?? 150_000) > 0 ? [{ statut: 'CONFIRME', referenceTransaction: 'CCP-REF-1', numeroPayeur: '620000001' }] : []),
      ],
    },
  },
});

const auditDe = (action: string) => prisma.journalAudit.create.mock.calls.map((c) => c[0].data).find((d) => d.action === action);

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });
  prisma.remboursementSeance.create.mockImplementation(async ({ data }) => ({ id: 'rs-1', numero: data.numero, montantGnf: data.montantGnf }));
  prisma.remboursementSeance.updateMany.mockResolvedValue({ count: 1 });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'agent-1' }]);
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });
  prochainNumero.mockResolvedValue('RS-2026-000001');
  getValeursParametres.mockResolvedValue({ teleconsultation: { ouverte: true, numeroUrgence: '' } });
});

describe('la part rendue', () => {
  it.each([
    [150_000, 100, 150_000], [150_000, 0, 0], [150_000, 50, 75_000], [100_001, 50, 50_000], [0, 100, 0], [150_000, 150, 150_000],
  ])('paye %i, %i %% : %i GNF, jamais plus que paye', (paye, pct, attendu) => {
    expect(montantARendre(paye, pct)).toBe(attendu);
  });
});

// ── Le patient annule ────────────────────────────────────────────────

describe('le patient annule sa seance', () => {
  it('dans le delai : tout est rendu, a l administration de la plateforme', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await annulerParPatient('u-pat', 'rdv-1', avant(3 * 60));
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: { in: ['PLANIFIE', 'PRESENT'] }, seanceDebutLe: null },
      data: expect.objectContaining({ statut: 'ANNULE', origineAnnulation: 'PATIENT', idAnnuleePar: 'u-pat' }),
    });
    expect(prisma.remboursementSeance.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        numero: 'RS-2026-000001', idRendezVous: 'rdv-1', idFacture: 'fv-1', idStructure: 'struct-A',
        payeGnf: 150_000, pourcentage: 100, montantGnf: 150_000, raison: 'ANNULATION_PATIENT',
        referencePaiement: 'CCP-REF-1', numeroPayeur: '620000001',
      }),
    }));
    expect(prochainNumero).toHaveBeenCalledWith('RS', prisma);
  });

  it('hors delai : le pourcentage fige sur la seance, 0 % par defaut, donc rien a rendre', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await annulerParPatient('u-pat', 'rdv-1', avant(60));
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
    expect(auditDe('TELECONSULTATION_ANNULEE').metadonnees).toMatchObject({ origine: 'PATIENT', dansLeDelai: false, pourcentage: 0, remboursement: null });
  });

  it('hors delai, avec 30 % figes : 30 % de ce qui a ete paye', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ pourcent: 30 }));
    await annulerParPatient('u-pat', 'rdv-1', avant(30));
    expect(prisma.remboursementSeance.create.mock.calls[0][0].data).toMatchObject({ pourcentage: 30, montantGnf: 45_000, raison: 'ANNULATION_TARDIVE' });
  });

  it('la regle figee sur la seance compte, pas celle de la clinique aujourd hui', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ delai: 24 }));
    await annulerParPatient('u-pat', 'rdv-1', avant(3 * 60));
    expect(prisma.reglesTeleconsultation.findUnique).not.toHaveBeenCalled();
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
  });

  it('non payee : rien a rendre, la facture est annulee (pas de dette)', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ paye: 0 }));
    await annulerParPatient('u-pat', 'rdv-1', avant(3 * 60));
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
    expect(prisma.factureVisite.updateMany).toHaveBeenCalledWith({ where: { id: 'fv-1', statut: 'OUVERTE', payeGnf: 0 }, data: { statut: 'ANNULEE' } });
  });

  it('payee : la facture reste, le remboursement dit ce qui est rendu', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await annulerParPatient('u-pat', 'rdv-1', avant(3 * 60));
    expect(prisma.factureVisite.updateMany).not.toHaveBeenCalled();
  });

  it('refuse a l heure passee, une seance commencee, ou un paiement en attente', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await expect(annulerParPatient('u-pat', 'rdv-1', apres(1))).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'EN_CONSULTATION', seanceDebutLe: HEURE }));
    await expect(annulerParPatient('u-pat', 'rdv-1', avant(5))).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ enAttente: true }));
    await expect(annulerParPatient('u-pat', 'rdv-1', avant(3 * 60))).rejects.toThrow(/paiement attend/);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('la seance d un autre patient est introuvable', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await expect(annulerParPatient('u-autre', 'rdv-1', avant(3 * 60))).rejects.toBeInstanceOf(NotFoundError);
  });

  it('previent le patient (espace + e-mail), le medecin et l accueil ; jamais de SMS', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await annulerParPatient('u-pat', 'rdv-1', avant(3 * 60));
    const destinataires = notifierSansBloquer.mock.calls.map((c) => c[0].idUtilisateur);
    expect(destinataires).toEqual(expect.arrayContaining(['u-pat', 'med-1', 'agent-1']));
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'ANNULEE', destinataire: 'a@exemple.gn' }));
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });
});

// ── Une autre heure ──────────────────────────────────────────────────

describe('le patient demande une autre heure', () => {
  it('avant le delai : la demande va a l accueil, rien d autre ne change', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await demanderAutreHeure('u-pat', 'rdv-1', avant(3 * 60));
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'PLANIFIE', autreHeureDemandeeLe: null }, data: { autreHeureDemandeeLe: avant(3 * 60) },
    });
    expect(auditDe('TELECONSULTATION_AUTRE_HEURE_DEMANDEE')).toBeDefined();
    expect(notifierSansBloquer.mock.calls.map((c) => c[0].idUtilisateur)).toEqual(['agent-1']);
  });

  it('apres le delai, ou deux fois : refuse', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await expect(demanderAutreHeure('u-pat', 'rdv-1', avant(60))).rejects.toThrow(/delai est passe/);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ autreHeureDemandeeLe: avant(5 * 60) }));
    await expect(demanderAutreHeure('u-pat', 'rdv-1', avant(3 * 60))).rejects.toBeInstanceOf(ConflictError);
  });
});

// ── La clinique annule ───────────────────────────────────────────────

describe('la clinique annule', () => {
  it('avec un motif de la liste ; payee, le patient choisira (pas de remboursement d office)', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await annulerParClinique(agent, 'rdv-1', 'MEDECIN_INDISPONIBLE', avant(60));
    expect(prisma.rendezVous.updateMany.mock.calls[0][0].data).toMatchObject({
      statut: 'ANNULE', origineAnnulation: 'CLINIQUE', motifAnnulation: 'MEDECIN_INDISPONIBLE', idAnnuleePar: 'agent-1',
    });
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
    expect(prisma.factureVisite.updateMany).not.toHaveBeenCalled();
    const avis = notifierSansBloquer.mock.calls.map((c) => c[0]).find((n) => n.idUtilisateur === 'u-pat');
    expect(avis.contenu).toMatch(/remboursement entier, ou nouvelle heure sans payer/);
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'ANNULEE_CLINIQUE' }));
  });

  it('non payee : la facture est annulee, rien a choisir', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ paye: 0 }));
    await annulerParClinique(agent, 'rdv-1', 'FERMETURE', avant(60));
    expect(prisma.factureVisite.updateMany).toHaveBeenCalled();
    const avis = notifierSansBloquer.mock.calls.map((c) => c[0]).find((n) => n.idUtilisateur === 'u-pat');
    expect(avis.contenu).toMatch(/rien a payer/);
  });

  it('refuse un motif hors liste, une autre clinique, une seance commencee, un autre metier', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await expect(annulerParClinique(agent, 'rdv-1', 'PARCE_QUE' as never)).rejects.toBeInstanceOf(ValidationError);
    expect(annulerSeanceCliniqueSchema.safeParse({ motif: 'Il a de la fievre' }).success).toBe(false);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ structure: 'struct-B' }));
    await expect(annulerParClinique(agent, 'rdv-1', 'AUTRE')).rejects.toBeInstanceOf(NotFoundError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'EN_CONSULTATION', seanceDebutLe: HEURE }));
    await expect(annulerParClinique(agent, 'rdv-1', 'AUTRE')).rejects.toBeInstanceOf(ConflictError);
    await expect(annulerParClinique(medecin, 'rdv-1', 'AUTRE')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('le journal : origine, motif de la liste, paye ou non ; aucun texte libre', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await annulerParClinique(agent, 'rdv-1', 'PROBLEME_TECHNIQUE', avant(60));
    expect(Object.keys(auditDe('TELECONSULTATION_ANNULEE').metadonnees).sort()).toEqual(['annuleeLe', 'motif', 'origine', 'payee', 'prevuLe']);
  });
});

// ── Le choix du patient ──────────────────────────────────────────────

describe('apres une annulation par la clinique, le patient choisit', () => {
  const annulee = (o: Options = {}) => seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE', ...o });

  it('remboursement : tout ce qui a ete paye', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(annulee());
    await choisirApresAnnulation('u-pat', 'rdv-1', 'REMBOURSEMENT');
    expect(prisma.remboursementSeance.create.mock.calls[0][0].data).toMatchObject({ pourcentage: 100, montantGnf: 150_000, raison: 'ANNULATION_CLINIQUE' });
  });

  it('nouvelle heure : pas de remboursement, l accueil est prevenu', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(annulee());
    await choisirApresAnnulation('u-pat', 'rdv-1', 'REPROGRAMMATION');
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
    expect(prisma.rendezVous.updateMany.mock.calls[0][0].data).toMatchObject({ choixPatient: 'REPROGRAMMATION' });
    expect(notifierSansBloquer.mock.calls.map((c) => c[0].idUtilisateur)).toEqual(['agent-1']);
  });

  it('un seul choix, et seulement apres une annulation par la clinique d une seance payee', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(annulee({ choixPatient: 'REMBOURSEMENT' }));
    await expect(choisirApresAnnulation('u-pat', 'rdv-1', 'REPROGRAMMATION')).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'ANNULE', origineAnnulation: 'PATIENT' }));
    await expect(choisirApresAnnulation('u-pat', 'rdv-1', 'REMBOURSEMENT')).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(annulee({ paye: 0 }));
    await expect(choisirApresAnnulation('u-pat', 'rdv-1', 'REMBOURSEMENT')).rejects.toBeInstanceOf(ConflictError);
  });
});

// ── Les absents ──────────────────────────────────────────────────────

describe('absent a H+15 sans etre entre dans la salle', () => {
  beforeEach(() => prisma.rendezVous.findMany.mockResolvedValue([{ id: 'rdv-1' }]));

  it('passe Absent, avec le pourcentage fige ; le patient et l accueil sont prevenus', async () => {
    // Seconde chance deja offerte une fois : la regle d'absence s'applique.
    prisma.rendezVous.findUnique.mockResolvedValue({ ...seance({ pourcent: 20 }), secondeChanceJusquA: avant(60) });
    expect(await marquerAbsents(apres(16))).toBe(1);
    expect(prisma.rendezVous.findMany.mock.calls[0][0].where).toEqual({
      mode: 'EN_LIGNE', statut: 'PLANIFIE', entreSalleLe: null, prevuLe: { lt: apres(1) },
      NOT: { episode: { factureVisite: { encaissements: { some: { statut: 'EN_ATTENTE' } } } } },
    });
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'PLANIFIE', entreSalleLe: null }, data: { statut: 'ABSENT', absentLe: apres(16), dansLaSalle: false },
    });
    expect(prisma.remboursementSeance.create.mock.calls[0][0].data).toMatchObject({ pourcentage: 20, montantGnf: 30_000, raison: 'ABSENCE' });
    expect(notifierSansBloquer.mock.calls.map((c) => c[0].idUtilisateur)).toEqual(expect.arrayContaining(['u-pat', 'agent-1']));
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'ABSENT' }));
  });

  it('0 % par defaut : rien a rendre', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await marquerAbsents(apres(16));
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
  });

  it('pas avant H+15, ni s il est entre dans la salle', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    expect(await marquerAbsents(apres(15))).toBe(0);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ entreSalleLe: avant(2) }));
    expect(await marquerAbsents(apres(30))).toBe(0);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('un paiement en attente : pas absent, ni facture annulee ; la seance attend le passage suivant', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ paye: 0, enAttente: true }));
    expect(await marquerAbsents(apres(30))).toBe(0);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
    expect(prisma.factureVisite.updateMany).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
    expect(envoyerCourrielTeleconsultation).not.toHaveBeenCalled();
    // Le paiement echoue ensuite : au passage suivant, la seance est absente.
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ paye: 0 }));
    expect(await marquerAbsents(apres(35))).toBe(1);
    expect(prisma.factureVisite.updateMany).toHaveBeenCalledWith({ where: { id: 'fv-1', statut: 'OUVERTE', payeGnf: 0 }, data: { statut: 'ANNULEE' } });
  });
});

// ── Sans choix du patient en 7 jours ─────────────────────────────────

describe('annulee par la clinique, payee, et le patient ne choisit pas', () => {
  const ANNULEE = new Date('2026-12-12T08:00:00Z');
  const jours = (j: number, minutes = 0) => new Date(ANNULEE.getTime() + j * 86_400_000 + minutes * 60_000);
  const sansChoix = (o: Options = {}) => seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE', annuleeLe: ANNULEE, ...o });
  beforeEach(() => prisma.rendezVous.findMany.mockResolvedValue([{ id: 'rdv-1' }]));

  it('au bout de 7 jours : remboursement entier, choix note, journal automatique, patient prevenu', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(sansChoix());
    expect(await rembourserSansChoix(jours(7))).toBe(1);
    expect(prisma.rendezVous.findMany.mock.calls[0][0].where).toEqual({
      mode: 'EN_LIGNE', statut: 'ANNULE', origineAnnulation: 'CLINIQUE', choixPatient: null,
      annuleeLe: { lte: ANNULEE }, remboursements: { none: { raison: { not: 'PAIEMENT_TARDIF' } } },
      episode: { factureVisite: { statut: { not: 'ANNULEE' }, payeGnf: { gt: 0 } } },
    });
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'ANNULE', origineAnnulation: 'CLINIQUE', choixPatient: null },
      data: { choixPatient: 'REMBOURSEMENT', choixLe: jours(7) },
    });
    expect(prisma.remboursementSeance.create.mock.calls[0][0].data).toMatchObject({
      raison: 'ANNULATION_CLINIQUE', pourcentage: 100, payeGnf: 150_000, montantGnf: 150_000, referencePaiement: 'CCP-REF-1',
    });
    const audit = auditDe('TELECONSULTATION_CHOIX_PATIENT');
    expect(audit.metadonnees).toMatchObject({ automatique: true, choix: 'REMBOURSEMENT', delaiJours: 7, remboursement: { numero: 'RS-2026-000001', montantGnf: 150_000 } });
    expect(JSON.stringify(audit)).not.toMatch(/Aissatou|Bah|motif/i);
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-pat', contenu: expect.stringContaining('remboursement entier') }));
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'REMBOURSEMENT_AUTOMATIQUE', destinataire: 'a@exemple.gn' }));
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  it('pas avant 7 jours', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(sansChoix());
    expect(await rembourserSansChoix(jours(7, -1))).toBe(0);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
  });

  it('rien si le patient a choisi, si rien n a ete paye, ou si un remboursement existe deja', async () => {
    for (const o of [
      { choixPatient: 'REPROGRAMMATION' },
      { paye: 0, factureStatut: 'ANNULEE' },
      { remboursements: [{ numero: 'RS-X', raison: 'ANNULATION_CLINIQUE', montantGnf: 150_000, statut: 'A_FAIRE', rembourseLe: null }] },
      { origineAnnulation: 'PATIENT' },
    ] as Options[]) {
      prisma.rendezVous.findUnique.mockResolvedValue(sansChoix(o));
      expect(await rembourserSansChoix(jours(8))).toBe(0);
    }
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
  });

  it('le patient choisit au meme moment : un seul gagnant, pas de remboursement en double', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(sansChoix());
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });
    expect(await rembourserSansChoix(jours(7))).toBe(0);
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
    expect(envoyerCourrielTeleconsultation).not.toHaveBeenCalled();
  });

  it('une erreur sur une seance n arrete pas les autres', async () => {
    prisma.rendezVous.findMany.mockResolvedValue([{ id: 'rdv-1' }, { id: 'rdv-2' }]);
    prisma.rendezVous.findUnique.mockRejectedValueOnce(new Error('panne')).mockResolvedValueOnce({ ...sansChoix(), id: 'rdv-2' });
    expect(await rembourserSansChoix(jours(7))).toBe(1);
  });
});

// ── Le paiement confirme trop tard ───────────────────────────────────

describe('un paiement confirme quand la seance ne peut plus avoir lieu', () => {
  const ENC = (o: { montant?: number; factureStatut?: string; payeApres?: number } = {}) => ({
    id: 'enc-9', montantGnf: o.montant ?? 150_000, referenceTransaction: 'CCP-TARD', numeroPayeur: '620000009',
    idFacture: 'fv-1', idStructure: 'struct-A',
    // payeGnf deja augmente de ce paiement (meme transaction).
    facture: { statut: o.factureStatut ?? 'OUVERTE', payeGnf: o.payeApres ?? (o.montant ?? 150_000), idEpisode: 'ep-1' },
  });
  const RDV = (statut: string, o: { seanceDebutLe?: Date | null; remboursements?: { raison: string; montantGnf: number }[] } = {}) => ({
    id: 'rdv-1', statut, prevuLe: HEURE, seanceDebutLe: o.seanceDebutLe ?? null,
    patient: { utilisateur: { id: 'u-pat' } }, remboursements: o.remboursements ?? [],
  });
  const creations = () => prisma.remboursementSeance.create.mock.calls.map((c) => c[0].data);

  it.each(['ANNULE', 'ABSENT'])('seance %s : 100 %% de ce paiement, nomme, a la plateforme', async (statut) => {
    prisma.encaissementVisite.findUnique.mockResolvedValue(ENC());
    prisma.rendezVous.findFirst.mockResolvedValue(RDV(statut, { remboursements: [{ raison: 'ANNULATION_TARDIVE', montantGnf: 45_000 }] }));
    const p = await traiterPaiementTardif(prisma as never, 'enc-9', apres(60));
    expect(p).toEqual({ idRendezVous: 'rdv-1', numero: 'RS-2026-000001', montantGnf: 150_000, devenuAbsent: false });
    expect(prisma.rendezVous.findFirst.mock.calls[0][0].where).toEqual({ mode: 'EN_LIGNE', idEpisode: 'ep-1' });
    expect(creations()).toEqual([expect.objectContaining({
      idRendezVous: 'rdv-1', idEncaissement: 'enc-9', raison: 'PAIEMENT_TARDIF', pourcentage: 100,
      payeGnf: 150_000, montantGnf: 150_000, referencePaiement: 'CCP-TARD', numeroPayeur: '620000009',
    })]);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
    const audit = auditDe('TELECONSULTATION_PAIEMENT_TARDIF');
    expect(audit.metadonnees).toMatchObject({ automatique: true, idEncaissement: 'enc-9', statutSeance: statut, remboursement: { montantGnf: 150_000 } });
    expect(JSON.stringify(audit)).not.toMatch(/Aissatou|Bah|motif/i);
  });

  it('facture deja annulee : rendu en entier, meme si la seance dit autre chose', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue(ENC({ factureStatut: 'ANNULEE', montant: 80_000 }));
    prisma.rendezVous.findFirst.mockResolvedValue(RDV('TERMINE'));
    expect((await traiterPaiementTardif(prisma as never, 'enc-9', apres(60)))!.montantGnf).toBe(80_000);
    expect(creations()[0]).toMatchObject({ raison: 'PAIEMENT_TARDIF', montantGnf: 80_000, payeGnf: 80_000 });
  });

  it('seance planifiee, salle fermee, pas commencee : Absent SANS le pourcentage de la clinique', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue(ENC());
    prisma.rendezVous.findFirst.mockResolvedValue(RDV('PLANIFIE'));
    const p = await traiterPaiementTardif(prisma as never, 'enc-9', apres(16));
    expect(p).toMatchObject({ devenuAbsent: true, montantGnf: 150_000 });
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'PLANIFIE', seanceDebutLe: null },
      data: { statut: 'ABSENT', absentLe: apres(16), dansLaSalle: false },
    });
    // Rien d'autre n'avait ete paye : un seul remboursement, celui du paiement, a 100 %.
    expect(creations()).toEqual([expect.objectContaining({ raison: 'PAIEMENT_TARDIF', pourcentage: 100, montantGnf: 150_000 })]);
    expect(auditDe('TELECONSULTATION_PAIEMENT_TARDIF').metadonnees).toMatchObject({ devenuAbsent: true, sansPourcentageClinique: true, statutSeance: 'ABSENT' });
  });

  it('salle fermee, avec un acompte paye avant : l acompte aussi rendu en entier (pas de pourcentage), deux remboursements distincts', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue(ENC({ montant: 100_000, payeApres: 150_000 }));
    prisma.encaissementVisite.findFirst.mockResolvedValue({ referenceTransaction: 'CAISSE-1', numeroPayeur: null });
    prisma.rendezVous.findFirst.mockResolvedValue(RDV('PLANIFIE'));
    prochainNumero.mockResolvedValueOnce('RS-2026-000001').mockResolvedValueOnce('RS-2026-000002');
    const p = await traiterPaiementTardif(prisma as never, 'enc-9', apres(20));
    expect(creations()).toEqual([
      expect.objectContaining({ raison: 'ABSENCE', pourcentage: 100, payeGnf: 50_000, montantGnf: 50_000, referencePaiement: 'CAISSE-1' }),
      expect.objectContaining({ raison: 'PAIEMENT_TARDIF', idEncaissement: 'enc-9', montantGnf: 100_000 }),
    ]);
    expect(creations()[0].idEncaissement).toBeUndefined();
    expect(p!.montantGnf).toBe(150_000);
  });

  it('le job d absence est passe juste avant : seul ce paiement est rendu, pas deux fois l argent d avant', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue(ENC({ montant: 100_000, payeApres: 150_000 }));
    prisma.rendezVous.findFirst.mockResolvedValue(RDV('PLANIFIE'));
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });
    const p = await traiterPaiementTardif(prisma as never, 'enc-9', apres(20));
    expect(p).toMatchObject({ devenuAbsent: false, montantGnf: 100_000 });
    expect(creations()).toEqual([expect.objectContaining({ raison: 'PAIEMENT_TARDIF', montantGnf: 100_000 })]);
  });

  it('rien tant que la seance peut avoir lieu : salle encore ouverte, seance commencee, ou terminee et payee', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue(ENC());
    for (const [rdv, quand] of [
      [RDV('PLANIFIE'), apres(15)],
      [RDV('PLANIFIE', { seanceDebutLe: apres(10) }), apres(30)],
      [RDV('PRESENT'), apres(30)],
      [RDV('TERMINE'), apres(60)],
    ] as const) {
      prisma.rendezVous.findFirst.mockResolvedValue(rdv);
      expect(await traiterPaiementTardif(prisma as never, 'enc-9', quand)).toBeNull();
    }
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('rien pour une facture sans seance en ligne (le cabinet n est pas touche)', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue(ENC({ factureStatut: 'ANNULEE' }));
    prisma.rendezVous.findFirst.mockResolvedValue(null);
    expect(await traiterPaiementTardif(prisma as never, 'enc-9', apres(60))).toBeNull();
    expect(prisma.remboursementSeance.create).not.toHaveBeenCalled();
  });

  it('le patient est prevenu (espace + e-mail), l accueil si la seance devient absente ; jamais de SMS', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'ABSENT' }));
    await prevenirPaiementTardif({ idRendezVous: 'rdv-1', numero: 'RS-1', montantGnf: 150_000, devenuAbsent: true });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-pat', contenu: expect.stringContaining('rendu en entier') }));
    expect(notifierSansBloquer.mock.calls.map((c) => c[0].idUtilisateur)).toContain('agent-1');
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'PAIEMENT_TARDIF' }));
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  it('apres un paiement tardif rendu, le choix « remboursement » ne rend pas ce meme argent une seconde fois', async () => {
    // La clinique avait annule une seance payee 150 000 ; un 2e paiement de 20 000, arrive trop tard, est deja rendu.
    prisma.rendezVous.findUnique.mockResolvedValue(seance({
      statut: 'ANNULE', origineAnnulation: 'CLINIQUE', paye: 170_000,
      remboursements: [{ numero: 'RS-T', raison: 'PAIEMENT_TARDIF', montantGnf: 20_000, statut: 'A_FAIRE', rembourseLe: null }],
    }));
    await choisirApresAnnulation('u-pat', 'rdv-1', 'REMBOURSEMENT');
    expect(creations()[0]).toMatchObject({ raison: 'ANNULATION_CLINIQUE', payeGnf: 150_000, montantGnf: 150_000 });
  });

  it('sans choix en 7 jours : un paiement tardif deja rendu n empeche pas le remboursement de la seance', async () => {
    const ANNULEE = new Date('2026-12-12T08:00:00Z');
    prisma.rendezVous.findMany.mockResolvedValue([{ id: 'rdv-1' }]);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({
      statut: 'ANNULE', origineAnnulation: 'CLINIQUE', annuleeLe: ANNULEE, paye: 170_000,
      remboursements: [{ numero: 'RS-T', raison: 'PAIEMENT_TARDIF', montantGnf: 20_000, statut: 'A_FAIRE', rembourseLe: null }],
    }));
    expect(await rembourserSansChoix(new Date(ANNULEE.getTime() + 7 * 86_400_000))).toBe(1);
    expect(creations()[0]).toMatchObject({ raison: 'ANNULATION_CLINIQUE', montantGnf: 150_000 });
  });
});

// ── L'administration de la plateforme rembourse ──────────────────────

describe('l administration de la plateforme rembourse', () => {
  const remboursement = (statut = 'A_FAIRE') => ({
    id: 'rs-1', numero: 'RS-2026-000001', creeLe: new Date(), payeGnf: 150_000, pourcentage: 100, montantGnf: 150_000,
    raison: 'ANNULATION_PATIENT', statut, referencePaiement: 'CCP-REF-1', numeroPayeur: '620000001',
    rembourseLe: null, referenceRemboursement: null, idRendezVous: 'rdv-1',
    facture: {
      structure: { id: 'struct-A', nom: 'Clinique A' },
      patient: { utilisateur: { id: 'u-pat', prenom: 'Aissatou', nom: 'Bah', telephone: '620000001', email: 'a@exemple.gn', langue: 'fr' } },
    },
  });

  it('liste les remboursements a faire, sans contenu medical', async () => {
    prisma.remboursementSeance.findMany.mockResolvedValue([remboursement()]);
    const [r] = await listerRemboursements();
    expect(prisma.remboursementSeance.findMany.mock.calls[0][0]).toMatchObject({ where: { statut: 'A_FAIRE' }, orderBy: { creeLe: 'asc' } });
    expect(r).toMatchObject({ numero: 'RS-2026-000001', montantGnf: 150_000, referencePaiement: 'CCP-REF-1', structure: { nom: 'Clinique A' } });
    expect(JSON.stringify(prisma.remboursementSeance.findMany.mock.calls[0][0].select)).not.toMatch(/motif|diagnostic|consultation/i);
  });

  it('marque fait avec la reference Chap Chap Pay ; au journal ; le patient est prevenu', async () => {
    prisma.remboursementSeance.findUnique.mockResolvedValue(remboursement());
    await marquerRembourse(superAdmin, 'rs-1', '  CCP-RMB-9  ', new Date('2026-12-21T08:00:00Z'));
    expect(prisma.remboursementSeance.updateMany).toHaveBeenCalledWith({
      where: { id: 'rs-1', statut: 'A_FAIRE' },
      data: { statut: 'REMBOURSE', rembourseLe: new Date('2026-12-21T08:00:00Z'), idRemboursePar: 'sup', referenceRemboursement: 'CCP-RMB-9' },
    });
    expect(auditDe('REMBOURSEMENT_SEANCE_FAIT').metadonnees).toEqual({
      numero: 'RS-2026-000001', montantGnf: 150_000, referenceRemboursement: 'CCP-RMB-9', rembourseLe: '2026-12-21T08:00:00.000Z',
    });
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'REMBOURSEE' }));
  });

  it('un seul gagnant ; ni l admin national ni la clinique ne remboursent', async () => {
    prisma.remboursementSeance.findUnique.mockResolvedValue(remboursement());
    prisma.remboursementSeance.updateMany.mockResolvedValue({ count: 0 });
    await expect(marquerRembourse(superAdmin, 'rs-1', 'CCP-RMB-9')).rejects.toBeInstanceOf(ConflictError);
    await expect(marquerRembourse(adminNational, 'rs-1', 'CCP-RMB-9')).rejects.toBeInstanceOf(NotFoundError);
    await expect(marquerRembourse(agent, 'rs-1', 'CCP-RMB-9')).rejects.toBeInstanceOf(NotFoundError);
    expect(marquerRembourseSchema.safeParse({ referenceRemboursement: 'x' }).success).toBe(false);
  });
});

// ── L'accueil reprogramme ────────────────────────────────────────────

describe('l accueil reprogramme, sans nouveau paiement', () => {
  const nouvelle = () => ({ prevuLe: new Date(Date.now() + 5 * 86_400_000).toISOString() });
  beforeEach(() => prisma.rendezVous.findFirst.mockResolvedValue(null));

  it('une autre heure demandee : la demande est effacee, la seance ne se gene pas elle-meme', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ autreHeureDemandeeLe: avant(5 * 60) }));
    await reprogrammerSeance(agent, 'rdv-1', nouvelle());
    expect(prisma.rendezVous.findFirst.mock.calls[0][0].where).toMatchObject({ id: { not: 'rdv-1' } });
    expect(prisma.rendezVous.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'rdv-1', statut: 'PLANIFIE' },
      data: { statut: 'PLANIFIE', autreHeureDemandeeLe: null },
    });
    expect(auditDe('TELECONSULTATION_REPROGRAMMEE').metadonnees).toMatchObject({ raison: 'AUTRE_HEURE_DEMANDEE', sansNouvelleFacture: true });
  });

  it('un report choisi par le patient apres une annulation de la clinique', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE', choixPatient: 'REPROGRAMMATION' }));
    await reprogrammerSeance(agent, 'rdv-1', nouvelle());
    expect(prisma.rendezVous.updateMany.mock.calls[0][0].data).toMatchObject({ statut: 'PLANIFIE', origineAnnulation: null, choixPatient: null, annuleeLe: null });
  });

  it('refuse une seance planifiee sans demande, ou annulee sans choix de report', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await expect(reprogrammerSeance(agent, 'rdv-1', nouvelle())).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE' }));
    await expect(reprogrammerSeance(agent, 'rdv-1', nouvelle())).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'ANNULE', origineAnnulation: 'PATIENT' }));
    await expect(reprogrammerSeance(agent, 'rdv-1', nouvelle())).rejects.toBeInstanceOf(ConflictError);
  });
});

// ── La regle de la clinique ──────────────────────────────────────────

describe('la regle d annulation de la clinique', () => {
  beforeEach(() => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'struct-A', structure: { type: 'CLINIQUE' } });
    prisma.acteTarife.count.mockResolvedValue(1);
    prisma.acteTarife.findMany.mockResolvedValue([]);
    prisma.reglesTeleconsultation.findUnique.mockResolvedValue(null);
  });
  const dto = (delai: number, pourcent: number) => ({ proposee: true, idsActesEnLigne: ['acte-1'], dureeMinutes: 20, delaiAnnulationHeures: delai, remboursementTardifPourcent: pourcent });

  it.each([[-1, 0], [73, 0], [1.5, 0], [2, -1], [2, 101], [2, 12.5]])('refuse %s h / %s %%', async (delai, pourcent) => {
    await expect(definirReglesTeleconsultation('resp-1', dto(delai, pourcent))).rejects.toBeInstanceOf(ValidationError);
    expect(reglesTeleconsultationSchema.safeParse(dto(delai, pourcent)).success).toBe(false);
  });

  it('enregistre delai et pourcentage, au journal', async () => {
    await definirReglesTeleconsultation('resp-1', dto(6, 25));
    expect(prisma.reglesTeleconsultation.upsert.mock.calls[0][0].update).toMatchObject({ delaiAnnulationHeures: 6, remboursementTardifPourcent: 25 });
    expect(auditDe('REGLAGE_TELECONSULTATION').metadonnees.apres).toMatchObject({ delaiAnnulationHeures: 6, remboursementTardifPourcent: 25 });
  });
});

// ── Montree avant de payer ───────────────────────────────────────────

describe('la regle est montree avant de payer', () => {
  it('la facture d une seance en ligne porte la regle figee et la limite', async () => {
    prisma.patientProfile.findUnique.mockResolvedValue(null);
    prisma.factureVisite.findMany.mockResolvedValue([{
      id: 'fv-1', numero: 'FV-1', creeLe: new Date(), totalGnf: 150_000, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 0,
      assureur: null, structure: { nom: 'Clinique A' }, lignes: [], encaissements: [],
      episode: { rendezVous: [{ prevuLe: HEURE, delaiAnnulationHeures: 4, remboursementTardifPourcent: 10 }] },
    }]);
    const [f] = await mesFacturesVisite('u-pat');
    expect(f!.seanceEnLigne).toEqual({
      delaiHeures: 4, remboursementTardifPourcent: 10, prevuLe: HEURE.toISOString(), limiteAnnulationLe: avant(4 * 60).toISOString(),
    });
  });
});
