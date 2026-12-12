// Lot T3 (2026-12-12) : la salle d'attente de la consultation en ligne.
//
// Le patient entre de 5 minutes avant a 15 minutes apres l'heure, seance
// payee. Son clic note la presence (PRESENT, arrivee a cette heure) : il entre
// dans la file du medecin. Il peut sortir et revenir ; la premiere arrivee
// est gardee. L'accueil confirme ou corrige (« pas arrive ») ; qui et quand
// vont au journal d'audit, sans texte medical.
import { entrerDansLaSalle, quitterLaSalle } from '../src/services/salle-teleconsultation.service';
import { confirmerPresence, corrigerPresence } from '../src/services/teleconsultation-accueil.service';
import { pointerPresence } from '../src/services/hopital.service';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    rendezVous: { findFirst: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn();
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/realtime/rendez-vous.events', () => ({ diffuserRendezVous: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(), envoyerSmsSimule: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerCourrielTeleconsultation: jest.fn() }));
jest.mock('../src/services/parametres.service', () => {
  const vrai = jest.requireActual('../src/services/parametres.service');
  return { ...vrai, getValeursParametres: jest.fn(), getIdentitePlateforme: jest.fn() };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M; findMany: M };
    rendezVous: { findFirst: M; findUnique: M; findUniqueOrThrow: M; update: M; updateMany: M };
    journalAudit: { create: M };
    $transaction: M;
  };
};
const { getValeursParametres } = jest.requireMock('../src/services/parametres.service') as { getValeursParametres: M };
const { notifierSansBloquer, envoyerSmsSimule } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M; envoyerSmsSimule: M };
const { diffuserRendezVous } = jest.requireMock('../src/realtime/rendez-vous.events') as { diffuserRendezVous: M };

const HEURE = new Date('2026-12-20T10:00:00Z');
const minutes = (n: number) => new Date(HEURE.getTime() + n * 60_000);
const agent: JwtPayload = { userId: 'agent-1', role: 'AGENT_ACCUEIL' } as JwtPayload;
const medecinSeul: JwtPayload = { userId: 'med-1', role: 'MEDECIN' } as JwtPayload;

const seance = (extra: Record<string, unknown> = {}) => ({
  id: 'rdv-1', prevuLe: HEURE, dureeMinutes: 20, statut: 'PLANIFIE', mode: 'EN_LIGNE',
  entreSalleLe: null, dansLaSalle: false, presenceConfirmeeLe: null, idEpisode: 'ep-1', idMedecin: 'med-1',
  medecin: { id: 'med-1', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
  patient: { id: 'pat-1', utilisateur: { id: 'u-pat', prenom: 'Aissatou', nom: 'Bah', email: null, langue: 'fr' } },
  episode: { idStructure: 'struct-A', factureVisite: { id: 'fv', statut: 'OUVERTE', totalGnf: 150000, remiseGnf: 0, payeGnf: 150000, partAssureurGnf: 0 } },
  ...extra,
});

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  getValeursParametres.mockResolvedValue({ teleconsultation: { ouverte: true, numeroUrgence: '' } });
  prisma.rendezVous.findFirst.mockResolvedValue(seance());
  prisma.rendezVous.findUniqueOrThrow.mockResolvedValue(seance({ statut: 'PRESENT', dansLaSalle: true, entreSalleLe: minutes(-2) }));
  prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });
  prisma.utilisateur.findMany.mockResolvedValue([{ id: 'agent-1' }]);
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });
});

describe('entrer dans la salle', () => {
  it('le clic note la presence : PRESENT, arrivee a cette heure, medecin et accueil prevenus', async () => {
    const vue = await entrerDansLaSalle('u-pat', 'rdv-1', minutes(-2));
    expect(prisma.rendezVous.findFirst.mock.calls[0][0].where).toEqual({ id: 'rdv-1', mode: 'EN_LIGNE', patient: { idUtilisateur: 'u-pat' } });
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'PLANIFIE', entreSalleLe: null },
      data: { statut: 'PRESENT', arriveeLe: minutes(-2), entreSalleLe: minutes(-2), dansLaSalle: true },
    });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'med-1', lienAction: '/medecin/agenda' }));
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'agent-1', lienAction: '/hopital/teleconsultations' }));
    expect(diffuserRendezVous).toHaveBeenCalledWith('rdv-1');
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
    expect(vue).toMatchObject({ statut: 'PRESENT', dansLaSalle: true, salleOuvreLe: minutes(-5).toISOString(), salleFermeLe: minutes(15).toISOString() });
  });

  it('un retour garde la premiere arrivee et ne previent personne', async () => {
    prisma.rendezVous.findFirst.mockResolvedValue(seance({ statut: 'PRESENT', entreSalleLe: minutes(-4) }));
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });
    await entrerDansLaSalle('u-pat', 'rdv-1', minutes(3));
    expect(prisma.rendezVous.update).toHaveBeenCalledWith({ where: { id: 'rdv-1' }, data: { dansLaSalle: true } });
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it.each([[-6, 'avant H-5'], [16, 'apres H+15']])('refuse a %s minutes (%s)', async (n) => {
    await expect(entrerDansLaSalle('u-pat', 'rdv-1', minutes(n))).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });

  it.each([-5, 15])('accepte aux bornes (%s minutes)', async (n) => {
    await expect(entrerDansLaSalle('u-pat', 'rdv-1', minutes(n))).resolves.toBeDefined();
  });

  it('salle fermee tant que la seance n est pas payee', async () => {
    prisma.rendezVous.findFirst.mockResolvedValue(seance({
      episode: { idStructure: 'struct-A', factureVisite: { id: 'fv', statut: 'OUVERTE', totalGnf: 150000, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 0 } },
    }));
    await expect(entrerDansLaSalle('u-pat', 'rdv-1', minutes(0))).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('refuse une seance terminee, annulee ou absente', async () => {
    for (const statut of ['TERMINE', 'ANNULE', 'ABSENT']) {
      prisma.rendezVous.findFirst.mockResolvedValue(seance({ statut }));
      await expect(entrerDansLaSalle('u-pat', 'rdv-1', minutes(0))).rejects.toBeInstanceOf(ConflictError);
    }
  });

  it('refuse la seance d un autre patient, et quand le pays a ferme', async () => {
    prisma.rendezVous.findFirst.mockResolvedValue(null);
    await expect(entrerDansLaSalle('u-autre', 'rdv-1', minutes(0))).rejects.toBeInstanceOf(NotFoundError);
    getValeursParametres.mockResolvedValue({ teleconsultation: { ouverte: false, numeroUrgence: '' } });
    await expect(entrerDansLaSalle('u-pat', 'rdv-1', minutes(0))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('quitter la salle garde la presence et l heure d arrivee', async () => {
    await quitterLaSalle('u-pat', 'rdv-1');
    expect(prisma.rendezVous.update).toHaveBeenCalledWith({ where: { id: 'rdv-1' }, data: { dansLaSalle: false } });
    expect(diffuserRendezVous).toHaveBeenCalledWith('rdv-1');
  });
});

describe('l accueil confirme ou corrige', () => {
  beforeEach(() => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'PRESENT', entreSalleLe: minutes(-2), dansLaSalle: true }));
  });

  it('confirme : qui et quand au journal d audit, sans texte medical', async () => {
    await confirmerPresence(agent, 'rdv-1');
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', presenceConfirmeeLe: null, statut: { in: ['PRESENT', 'EN_CONSULTATION'] } },
      data: { presenceConfirmeeLe: expect.any(Date), idPresenceConfirmeePar: 'agent-1' },
    });
    const audit = prisma.journalAudit.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ action: 'PRESENCE_TELECONSULTATION_CONFIRMEE', idRessource: 'rdv-1', idUtilisateur: 'agent-1' });
    expect(JSON.stringify(audit)).not.toMatch(/motif|Toux/i);
    expect(diffuserRendezVous).toHaveBeenCalledWith('rdv-1');
  });

  it('un seul gagnant pour la confirmation', async () => {
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });
    await expect(confirmerPresence(agent, 'rdv-1')).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });

  it('ne confirme pas un patient qui n est pas entre, ni deux fois', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance());
    await expect(confirmerPresence(agent, 'rdv-1')).rejects.toBeInstanceOf(ConflictError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'PRESENT', entreSalleLe: minutes(-2), presenceConfirmeeLe: minutes(0) }));
    await expect(confirmerPresence(agent, 'rdv-1')).rejects.toBeInstanceOf(ConflictError);
  });

  it('corrige « pas arrive » : la seance sort de la file, le patient peut revenir', async () => {
    await corrigerPresence(agent, 'rdv-1');
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'rdv-1', statut: 'PRESENT' },
      data: { statut: 'PLANIFIE', arriveeLe: null, entreSalleLe: null, dansLaSalle: false, presenceConfirmeeLe: null, idPresenceConfirmeePar: null },
    });
    expect(prisma.journalAudit.create.mock.calls[0][0].data).toMatchObject({ action: 'PRESENCE_TELECONSULTATION_CORRIGEE', idUtilisateur: 'agent-1' });
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-pat' }));
  });

  it('ne corrige pas un patient deja appele par le medecin', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'EN_CONSULTATION', entreSalleLe: minutes(-2) }));
    await expect(corrigerPresence(agent, 'rdv-1')).rejects.toBeInstanceOf(ConflictError);
  });

  it('jamais le medecin seul, ni une seance d une autre clinique', async () => {
    await expect(confirmerPresence(medecinSeul, 'rdv-1')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.rendezVous.findUnique.mockResolvedValue(seance({ statut: 'PRESENT', entreSalleLe: minutes(-2), episode: { idStructure: 'struct-B', factureVisite: null } }));
    await expect(corrigerPresence(agent, 'rdv-1')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('la page Presences', () => {
  it('ne pointe pas une seance en ligne comme une arrivee au comptoir', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', role: 'AGENT_ACCUEIL' });
    prisma.rendezVous.findFirst.mockResolvedValue({ id: 'rdv-1', statut: 'PLANIFIE', mode: 'EN_LIGNE', idMedecin: 'med-1', idEpisode: 'ep-1', patient: { utilisateur: { prenom: 'A', nom: 'B' } } });
    await expect(pointerPresence(agent, 'rdv-1')).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
  });
});
