// Lot T4 (2026-12-12) : la seance video de la consultation en ligne.
//
// Ce que ce fichier tient :
//   - « Commencer » : le medecin de la seance seul, patient dans la salle,
//     seance payee, relais TURN en service ; la fiche est marquee en ligne et
//     recoit ce que le patient a declare, marque « declare par le patient » ;
//   - l'appel : strictement entre le medecin et le patient de la seance ; le
//     patient ne fait que relancer une seance commencee ; jusqu'a la fin
//     prevue + 10 minutes ;
//   - le premier decroche : EN_CONSULTATION, debut au journal d'audit ;
//   - « Terminer » : le medecin seul ; resume sans contenu medical ; debut,
//     fin et duree au journal d'audit ;
//   - « Interrompre » et le passage du temps : INTERROMPU, patient prevenu
//     dans son espace et par e-mail, accueil prevenu ;
//   - l'accueil reprogramme sans nouvelle facture ;
//   - la consultation en ligne ne s'ouvre pas sans relais.
import {
  commencerSeance, debuterSeance, declarerConstantes, interrompreSeance, interrompreSeancesNonFaites, lancerAppel, terminerSeance,
} from '../src/services/seance-video.service';
import { reprogrammerSeance } from '../src/services/teleconsultation-accueil.service';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    rendezVous: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    consultation: { create: jest.fn(), update: jest.fn() },
    ordonnance: { findMany: jest.fn(), updateMany: jest.fn() },
    constantesVitales: { findUnique: jest.fn(), create: jest.fn() },
    episodeSoins: { updateMany: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn();
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/realtime/rendez-vous.events', () => ({ diffuserRendezVous: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(), envoyerSmsSimule: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerCourrielTeleconsultation: jest.fn(), envoyerCourrielOrdonnanceDisponible: jest.fn() }));
jest.mock('../src/services/commande.service', () => ({ lancerRecherchePharmacie: jest.fn() }));
jest.mock('../src/services/appels.service', () => ({ lancerSeance: jest.fn(), terminerAppelsDeLaSeance: jest.fn() }));
jest.mock('../src/utils/relais-turn.util', () => ({ relaisDisponible: jest.fn() }));
jest.mock('../src/services/parametres.service', () => {
  const vrai = jest.requireActual('../src/services/parametres.service');
  return { ...vrai, getValeursParametres: jest.fn(), getIdentitePlateforme: jest.fn() };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M; findMany: M };
    rendezVous: { findFirst: M; findUnique: M; findMany: M; update: M; updateMany: M };
    consultation: { create: M; update: M };
    ordonnance: { findMany: M; updateMany: M };
    constantesVitales: { findUnique: M; create: M };
    episodeSoins: { updateMany: M };
    journalAudit: { create: M };
    $transaction: M;
  };
};
const { getValeursParametres } = jest.requireMock('../src/services/parametres.service') as { getValeursParametres: M };
const { notifierSansBloquer, envoyerSmsSimule } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M; envoyerSmsSimule: M };
const { envoyerCourrielTeleconsultation } = jest.requireMock('../src/services/email.service') as { envoyerCourrielTeleconsultation: M };
const appels = jest.requireMock('../src/services/appels.service') as { lancerSeance: M; terminerAppelsDeLaSeance: M };
const { relaisDisponible } = jest.requireMock('../src/utils/relais-turn.util') as { relaisDisponible: M };

const HEURE = new Date('2026-12-20T10:00:00Z');
const minutes = (n: number) => new Date(HEURE.getTime() + n * 60_000);
const medecin: JwtPayload = { userId: 'med-1', role: 'MEDECIN' } as JwtPayload;
const autreMedecin: JwtPayload = { userId: 'med-2', role: 'MEDECIN' } as JwtPayload;
const patient: JwtPayload = { userId: 'u-pat', role: 'PATIENT' } as JwtPayload;
const agent: JwtPayload = { userId: 'agent-1', role: 'AGENT_ACCUEIL' } as JwtPayload;
const PAYEE = { id: 'fv', statut: 'OUVERTE', totalGnf: 150000, remiseGnf: 0, payeGnf: 150000, partAssureurGnf: 0 };

const seance = (extra: Record<string, unknown> = {}) => ({
  id: 'rdv-1', prevuLe: HEURE, dureeMinutes: 20, statut: 'PRESENT', mode: 'EN_LIGNE',
  entreSalleLe: minutes(-3), dansLaSalle: true, presenceConfirmeeLe: null,
  seanceDebutLe: null, seanceFinLe: null, interrompueLe: null, raisonInterruption: null,
  temperatureDeclaree: null, poidsDeclareKg: null,
  idConsultation: null, idEpisode: 'ep-1', idMedecin: 'med-1',
  medecin: { id: 'med-1', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN', photoUrl: null },
  patient: {
    id: 'pat-1', idUtilisateur: 'u-pat',
    utilisateur: { id: 'u-pat', prenom: 'Aissatou', nom: 'Bah', photoUrl: null, email: 'a@exemple.gn', langue: 'fr' },
  },
  episode: { idStructure: 'struct-A', motif: 'Toux depuis trois jours', factureVisite: PAYEE },
  ...extra,
});

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  getValeursParametres.mockResolvedValue({ teleconsultation: { ouverte: true, numeroUrgence: '' }, prescription: { dureeValiditeJours: 30 } });
  prisma.ordonnance.findMany.mockResolvedValue([]);
  relaisDisponible.mockReturnValue(true);
  prisma.rendezVous.findUnique.mockResolvedValue(seance());
  prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });
  prisma.consultation.create.mockResolvedValue({ id: 'cons-1' });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'agent-1' }]);
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });
  appels.lancerSeance.mockResolvedValue({ ok: true, idAppel: 'a-1' });
});

describe('commencer : ouvrir la fiche en ligne', () => {
  it('ouvre une fiche marquee en ligne, avec les constantes declarees par le patient', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ temperatureDeclaree: 38.2, poidsDeclareKg: 61 }));
    const r = await commencerSeance(medecin, 'rdv-1', minutes(1));
    expect(r).toEqual({
      idRendezVous: 'rdv-1', idConsultation: 'cons-1',
      patient: { prenom: 'Aissatou', nom: 'Bah', photoUrl: null }, relanceJusquA: minutes(30).toISOString(),
    });
    const data = prisma.consultation.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ idPatient: 'pat-1', idEpisode: 'ep-1', enLigne: true, statut: 'EN_COURS', idMedecinValideur: 'med-1' });
    expect(data.constantes.create).toEqual({ temperature: 38.2, poidsKg: 61, alertes: [], declareesParPatient: true });
    // Une seule fiche par seance.
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({ where: { id: 'rdv-1', idConsultation: null }, data: { idConsultation: 'cons-1' } });
  });

  it('une seance reprogrammee reprend sa fiche', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-ancienne' }));
    const r = await commencerSeance(medecin, 'rdv-1', minutes(0));
    expect(r.idConsultation).toBe('cons-ancienne');
    expect(prisma.consultation.create).not.toHaveBeenCalled();
  });

  it('le medecin de la seance seul', async () => {
    await expect(commencerSeance(autreMedecin, 'rdv-1', minutes(0))).rejects.toBeInstanceOf(NotFoundError);
    await expect(commencerSeance(agent, 'rdv-1', minutes(0))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('sans relais TURN : refuse, clairement', async () => {
    relaisDisponible.mockReturnValue(false);
    await expect(commencerSeance(medecin, 'rdv-1', minutes(0))).rejects.toThrow(/relais video/);
  });

  it('patient pas encore dans la salle, seance non payee ou heure passee : refuse', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'PLANIFIE', entreSalleLe: null }));
    await expect(commencerSeance(medecin, 'rdv-1', minutes(0))).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ episode: { idStructure: 'struct-A', motif: 'x', factureVisite: { ...PAYEE, payeGnf: 0 } } }));
    await expect(commencerSeance(medecin, 'rdv-1', minutes(0))).rejects.toBeInstanceOf(ForbiddenError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await expect(commencerSeance(medecin, 'rdv-1', minutes(31))).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('l appel de la seance', () => {
  it('le medecin appelle le patient de la seance, une fois la fiche ouverte', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1' }));
    const r = await lancerAppel(medecin, 's-med', 'rdv-1', true, minutes(1));
    expect(r).toEqual({ ok: true, idAppel: 'a-1' });
    const [, socketId, dto] = appels.lancerSeance.mock.calls[0];
    expect(socketId).toBe('s-med');
    expect(dto).toMatchObject({ idAppele: 'u-pat', video: true, crochets: { idRendezVous: 'rdv-1' } });
    expect(dto.appelant).toEqual({ id: 'med-1', prenom: 'Dr Mamadou Diallo', nom: '', photoUrl: null });
  });

  it('personne d autre ne peut appeler', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1' }));
    const r = await lancerAppel(autreMedecin, 's-x', 'rdv-1', true, minutes(1));
    expect(r).toEqual(expect.objectContaining({ ok: false, raison: 'interdit' }));
    expect(appels.lancerSeance).not.toHaveBeenCalled();
    const r2 = await lancerAppel({ userId: 'u-autre', role: 'PATIENT' } as JwtPayload, 's-y', 'rdv-1', true, minutes(1));
    expect(r2.ok).toBe(false);
  });

  it('le patient relance une seance commencee, pas avant', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1' }));
    expect((await lancerAppel(patient, 's-pat', 'rdv-1', false, minutes(1))).ok).toBe(false);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1', statut: 'EN_CONSULTATION', seanceDebutLe: minutes(1) }));
    expect((await lancerAppel(patient, 's-pat', 'rdv-1', false, minutes(8))).ok).toBe(true);
    expect(appels.lancerSeance.mock.calls[0][2]).toMatchObject({ idAppele: 'med-1', video: false });
  });

  it('relance possible jusqu a la fin prevue + 10 minutes, pas au-dela', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1', statut: 'EN_CONSULTATION', seanceDebutLe: minutes(1) }));
    expect((await lancerAppel(medecin, 's-med', 'rdv-1', true, minutes(30))).ok).toBe(true);
    expect((await lancerAppel(medecin, 's-med', 'rdv-1', true, minutes(31))).ok).toBe(false);
  });

  it('sans relais : raison « relais »', async () => {
    relaisDisponible.mockReturnValue(false);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1' }));
    expect(await lancerAppel(medecin, 's-med', 'rdv-1', true, minutes(1))).toEqual(expect.objectContaining({ ok: false, raison: 'relais' }));
  });

  it('patient absent : il est prevenu dans son espace', async () => {
    appels.lancerSeance.mockResolvedValue({ ok: false, raison: 'absent', message: 'x' });
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1' }));
    await lancerAppel(medecin, 's-med', 'rdv-1', true, minutes(1));
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-pat', titre: 'Le medecin vous appelle' }));
  });

  it('le premier decroche : EN_CONSULTATION, debut au journal ; une relance ne le change pas', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue({ idMedecin: 'med-1' });
    await debuterSeance('rdv-1', minutes(2));
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'PRESENT', seanceDebutLe: null },
      data: { statut: 'EN_CONSULTATION', seanceDebutLe: minutes(2), dansLaSalle: false },
    });
    expect(prisma.journalAudit.create.mock.calls[0][0].data).toMatchObject({
      action: 'TELECONSULTATION_DEBUT', idRessource: 'rdv-1', idUtilisateur: 'med-1', metadonnees: { debutLe: minutes(2).toISOString() },
    });
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });
    prisma.journalAudit.create.mockClear();
    await debuterSeance('rdv-1', minutes(9));
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });
});

describe('terminer', () => {
  it('le medecin seul ; resume sans contenu medical ; debut, fin, duree au journal', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'EN_CONSULTATION', seanceDebutLe: minutes(1), idConsultation: 'cons-1' }));
    await terminerSeance(medecin, 'rdv-1', minutes(19));
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'EN_CONSULTATION' }, data: { statut: 'TERMINE', seanceFinLe: minutes(19), dansLaSalle: false },
    });
    expect(appels.terminerAppelsDeLaSeance).toHaveBeenCalledWith('rdv-1');
    const audit = prisma.journalAudit.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ action: 'TELECONSULTATION_FIN', idUtilisateur: 'med-1' });
    expect(audit.metadonnees).toEqual({ debutLe: minutes(1).toISOString(), finLe: minutes(19).toISOString(), dureeSecondes: 1080 });
    const resume = notifierSansBloquer.mock.calls[0][0];
    expect(resume.idUtilisateur).toBe('u-pat');
    expect(resume.contenu).toMatch(/18 min, avec Dr Mamadou Diallo/);
    expect(JSON.stringify([audit, resume])).not.toMatch(/Toux/);
  });

  it('refuse une seance pas commencee, et un autre medecin', async () => {
    await expect(terminerSeance(medecin, 'rdv-1', minutes(5))).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'EN_CONSULTATION', seanceDebutLe: minutes(1) }));
    await expect(terminerSeance(autreMedecin, 'rdv-1', minutes(5))).rejects.toBeInstanceOf(NotFoundError);
    await expect(terminerSeance(patient, 'rdv-1', minutes(5))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('interrompre', () => {
  it('la video est necessaire : interrompue, patient prevenu par e-mail, accueil prevenu', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'EN_CONSULTATION', seanceDebutLe: minutes(1) }));
    await interrompreSeance(medecin, 'rdv-1', { raison: 'VIDEO_REQUISE' }, minutes(6));
    expect(prisma.rendezVous.updateMany.mock.calls[0][0].data).toEqual({
      statut: 'INTERROMPU', interrompueLe: minutes(6), raisonInterruption: 'VIDEO_REQUISE', dansLaSalle: false,
    });
    expect(appels.terminerAppelsDeLaSeance).toHaveBeenCalledWith('rdv-1');
    expect(prisma.journalAudit.create.mock.calls[0][0].data).toMatchObject({
      action: 'TELECONSULTATION_INTERROMPUE', metadonnees: { interrompueLe: minutes(6).toISOString(), raison: 'VIDEO_REQUISE', automatique: false },
    });
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'INTERROMPUE', destinataire: 'a@exemple.gn' }));
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'agent-1', lienAction: '/hopital/teleconsultations' }));
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  it('refuse une raison inconnue, et une seance terminee', async () => {
    await expect(interrompreSeance(medecin, 'rdv-1', { raison: 'AUTRE' as never })).rejects.toBeInstanceOf(ValidationError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'TERMINE' }));
    await expect(interrompreSeance(medecin, 'rdv-1', { raison: 'COUPURE' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('passe la fin prevue + 10 min sans appel abouti : non faite, automatiquement', async () => {
    prisma.rendezVous.findMany.mockResolvedValue([
      { id: 'rdv-1', prevuLe: HEURE, dureeMinutes: 20, idMedecin: 'med-1' },
      { id: 'rdv-2', prevuLe: minutes(5), dureeMinutes: 20, idMedecin: 'med-1' },
    ]);
    const n = await interrompreSeancesNonFaites(minutes(31));
    expect(n).toBe(1);
    expect(prisma.rendezVous.findMany.mock.calls[0][0].where).toMatchObject({ mode: 'EN_LIGNE', statut: 'PRESENT', seanceDebutLe: null });
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.rendezVous.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'rdv-1', statut: { in: ['PRESENT'] } }, data: { raisonInterruption: 'NON_FAITE' },
    });
  });
});

describe('reprogrammer, sans nouvelle facture', () => {
  const interrompue = (extra: Record<string, unknown> = {}) => seance({ statut: 'INTERROMPU', interrompueLe: minutes(6), raisonInterruption: 'VIDEO_REQUISE', ...extra });

  it('meme seance, meme facture : seule l heure change ; tout repart de zero ; audit avant/apres', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(interrompue());
    prisma.rendezVous.findFirst.mockResolvedValue(null);
    const nouvelle = new Date(Date.now() + 2 * 86_400_000);
    await reprogrammerSeance(agent, 'rdv-1', { prevuLe: nouvelle.toISOString() });
    const { where, data } = prisma.rendezVous.updateMany.mock.calls[0][0];
    expect(where).toEqual({ id: 'rdv-1', statut: 'INTERROMPU' });
    expect(data).toMatchObject({
      statut: 'PLANIFIE', prevuLe: nouvelle, entreSalleLe: null, dansLaSalle: false, presenceConfirmeeLe: null,
      seanceDebutLe: null, interrompueLe: null, raisonInterruption: null, rappel1h: false,
    });
    expect(prisma.consultation.create).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create.mock.calls[0][0].data).toMatchObject({
      action: 'TELECONSULTATION_REPROGRAMMEE', idUtilisateur: 'agent-1',
      metadonnees: { avant: HEURE.toISOString(), apres: nouvelle.toISOString(), sansNouvelleFacture: true },
    });
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'FIXEE', resteGnf: 0 }));
  });

  it('refuse une seance pas interrompue, une heure passee, un medecin occupe', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'PLANIFIE' }));
    await expect(reprogrammerSeance(agent, 'rdv-1', { prevuLe: new Date(Date.now() + 86_400_000).toISOString() })).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(interrompue());
    await expect(reprogrammerSeance(agent, 'rdv-1', { prevuLe: '2020-01-01T10:00:00Z' })).rejects.toBeInstanceOf(ValidationError);
    prisma.rendezVous.findFirst.mockResolvedValue({ prevuLe: new Date(Date.now() + 86_400_000) });
    await expect(reprogrammerSeance(agent, 'rdv-1', { prevuLe: new Date(Date.now() + 86_400_000).toISOString() })).rejects.toBeInstanceOf(ConflictError);
  });

  it('le medecin ne reprogramme pas lui-meme', async () => {
    await expect(reprogrammerSeance(medecin, 'rdv-1', { prevuLe: new Date(Date.now() + 86_400_000).toISOString() })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('le patient declare ses constantes', () => {
  it('enregistre temperature et poids ; la fiche deja ouverte et vide les recoit', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1' }));
    prisma.constantesVitales.findUnique.mockResolvedValue(null);
    await declarerConstantes('u-pat', 'rdv-1', { temperature: 38.5, poidsKg: 60 });
    expect(prisma.rendezVous.update).toHaveBeenCalledWith({ where: { id: 'rdv-1' }, data: { temperatureDeclaree: 38.5, poidsDeclareKg: 60 } });
    expect(prisma.constantesVitales.create).toHaveBeenCalledWith({
      data: { idConsultation: 'cons-1', temperature: 38.5, poidsKg: 60, alertes: [], declareesParPatient: true },
    });
  });

  it('ce que le medecin a saisi ne s efface pas', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ idConsultation: 'cons-1' }));
    prisma.constantesVitales.findUnique.mockResolvedValue({ id: 'cv-1' });
    await declarerConstantes('u-pat', 'rdv-1', { temperature: 38.5 });
    expect(prisma.constantesVitales.create).not.toHaveBeenCalled();
  });

  it('un autre patient, ou une valeur hors bornes : refuse', async () => {
    await expect(declarerConstantes('u-autre', 'rdv-1', { temperature: 37 })).rejects.toBeInstanceOf(NotFoundError);
    await expect(declarerConstantes('u-pat', 'rdv-1', { temperature: 50 })).rejects.toBeInstanceOf(ValidationError);
  });
});
