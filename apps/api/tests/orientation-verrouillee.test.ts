// Lot O2 (2026-12-05) : un seul medecin responsable a la fois.
//
// Un patient oriente est verrouille. On n'oriente librement que s'il n'attend
// personne ou si son medecin a termine ; sinon « Changer de medecin » avec un
// motif, ou « Annuler l'orientation ». Peuvent le faire : qui a oriente, le
// responsable de la structure, le medecin lui-meme ; une fois la consultation
// commencee, ce medecin seul, qui passe la main. Prisma est simule.
import {
  annulerOrientation,
  changerMedecin,
  getEpisode,
  modifierEpisode,
  orienter,
  ouvrirConsultationDeLEpisode,
} from '../src/services/hopital.service';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/services/arrivee-labo.service', () => ({
  notifierArriveeDemande: jest.fn().mockResolvedValue(undefined),
  mentionUrgence: jest.fn().mockReturnValue(''),
}));
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn() },
    episodeSoins: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    orientationEpisode: { create: jest.fn() },
    journalAudit: { create: jest.fn() },
    rendezVous: { updateMany: jest.fn() },
    consultation: { findFirst: jest.fn(), create: jest.fn(), findUniqueOrThrow: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
// Paiement avant consultation (2026-12-26) : teste a part (paiement-avant-consultation.test.ts).
jest.mock('../src/services/tarifs-clinique.service', () => ({
  ...jest.requireActual('../src/services/tarifs-clinique.service'),
  lireReglesDeLaStructure: async () => ({ paiementAvantConsultation: false }),
}));
jest.mock('../src/services/notification.service', () => ({
  notifierSansBloquer: jest.fn().mockResolvedValue(undefined),
  envoyerSmsSimule: jest.fn().mockResolvedValue(undefined),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M };
    episodeSoins: { findFirst: M; update: M; updateMany: M };
    orientationEpisode: { create: M };
    journalAudit: { create: M };
    rendezVous: { updateMany: M };
    consultation: { findFirst: M; create: M; findUniqueOrThrow: M };
    $transaction: M;
  };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };

const accueil: JwtPayload = { userId: 'agent-1', role: 'AGENT_ACCUEIL', sessionId: 's' } as JwtPayload;
const autreAccueil: JwtPayload = { userId: 'agent-2', role: 'AGENT_ACCUEIL', sessionId: 's' } as JwtPayload;
const directeur: JwtPayload = { userId: 'dir-1', role: 'ADMIN_STRUCTURE', sessionId: 's' } as JwtPayload;
const drA: JwtPayload = { userId: 'med-a', role: 'MEDECIN', sessionId: 's' } as JwtPayload;
const drC: JwtPayload = { userId: 'med-c', role: 'MEDECIN', sessionId: 's' } as JwtPayload;

const A = { id: 'med-a', prenom: 'Amadou', nom: 'Barry', role: 'MEDECIN' };
const B = { id: 'med-b', prenom: 'Fanta', nom: 'Sylla', role: 'MEDECIN' };
const auteur = { id: 'agent-1', prenom: 'Kadiatou', nom: 'Toure', role: 'AGENT_ACCUEIL' };

/** Un patient oriente par l'agent 1 vers le Dr A, sans consultation. */
function episode(etat: Record<string, unknown> = {}) {
  return {
    id: 'ep-1', numero: 'EP-2026-000001', motif: 'Fievre', service: 'Pediatrie', statut: 'EN_COURS', notes: null,
    ouvertLe: new Date(), closLe: null, idPatient: 'pat-1', idStructure: 'struct-A',
    patient: { id: 'pat-1', sexe: 'F', dateNaissance: new Date('2019-01-01'), utilisateur: { prenom: 'Awa', nom: 'Diallo', telephone: '620000000' } },
    structure: { id: 'struct-A', nom: 'Clinique Ymba', type: 'CLINIQUE', prefecture: 'Conakry' },
    ouvertPar: auteur,
    idResponsable: 'med-a', responsable: A,
    demandesAnalyse: [], rendezVous: [], _count: { consultations: 0, demandesAnalyse: 0 },
    orientations: [{ id: 'o-1', type: 'ORIENTEE', creeLe: new Date(), idMedecin: 'med-a', idAuteur: 'agent-1', medecin: A, precedent: null, auteur, motif: null, service: 'Pediatrie' }],
    consultations: [],
    ...etat,
  };
}
const consultationOuverte = { consultations: [{ statut: 'EN_COURS', idMedecinValideur: null }] };

const notif = (id: string) => notifierSansBloquer.mock.calls.map((c) => c[0]).find((n) => n.idUtilisateur === id);

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });
  prisma.episodeSoins.updateMany.mockResolvedValue({ count: 1 });
  prisma.orientationEpisode.create.mockResolvedValue({});
  prisma.journalAudit.create.mockResolvedValue({});
  prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });
  notifierSansBloquer.mockResolvedValue(undefined);
});

/** Verification du medecin choisi, puis compte du patient. */
function medecinPuisPatient(m = B) {
  prisma.utilisateur.findFirst.mockImplementation(({ where }: { where: { id?: string } }) =>
    Promise.resolve(where.id ? m : { id: 'pat-u' }));
}

describe('orienter : un patient oriente est verrouille', () => {
  it('refuse un second medecin tant que le premier n a pas termine, en le nommant', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    medecinPuisPatient();

    await expect(orienter(accueil, 'ep-1', { idMedecin: 'med-b' })).rejects.toThrow(/deja oriente vers Dr Amadou Barry.*Changer de medecin/);
    expect(prisma.episodeSoins.updateMany).not.toHaveBeenCalled();
  });

  it('accepte un nouveau medecin quand le premier a valide sa consultation', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode({ consultations: [{ statut: 'TERMINEE', idMedecinValideur: 'med-a' }] }));
    medecinPuisPatient();

    await orienter(accueil, 'ep-1', { idMedecin: 'med-b' });

    expect(prisma.orientationEpisode.create.mock.calls[0][0].data).toMatchObject({ type: 'ORIENTEE', idMedecin: 'med-b', idPrecedent: 'med-a' });
  });

  it('deux agents en meme temps : le second perd, sans ecraser le premier', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode({ idResponsable: null, responsable: null, orientations: [] }));
    medecinPuisPatient();
    prisma.episodeSoins.updateMany.mockResolvedValue({ count: 0 });

    await expect(orienter(accueil, 'ep-1', { idMedecin: 'med-b' })).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.episodeSoins.updateMany.mock.calls[0][0].where).toMatchObject({ id: 'ep-1', idResponsable: null });
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('le medecin responsable ne se change plus par la modification de la fiche', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    await expect(modifierEpisode(accueil, 'ep-1', { idResponsable: 'med-b' })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.episodeSoins.update).not.toHaveBeenCalled();
  });
});

describe('changer de medecin', () => {
  it('exige un motif', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    await expect(changerMedecin(accueil, 'ep-1', { idMedecin: 'med-b', motif: ' ' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse un agent d accueil qui n a pas oriente ce patient', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    await expect(changerMedecin(autreAccueil, 'ep-1', { idMedecin: 'med-b', motif: 'Medecin absent' }))
      .rejects.toBeInstanceOf(ForbiddenError);
  });

  it('le responsable de la structure le peut, meme sans avoir oriente', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    medecinPuisPatient();
    await changerMedecin(directeur, 'ep-1', { idMedecin: 'med-b', motif: 'Medecin absent' });
    expect(prisma.orientationEpisode.create.mock.calls[0][0].data).toMatchObject({ type: 'CHANGEE', idAuteur: 'dir-1' });
  });

  it('annule et reoriente d un geste, garde le chemin et previent chacun clairement', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    medecinPuisPatient();
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });

    await changerMedecin(accueil, 'ep-1', { idMedecin: 'med-b', motif: 'Le Dr Barry est en conge' });

    // Le verrou : seulement si l episode a encore le Dr A.
    expect(prisma.episodeSoins.updateMany.mock.calls[0][0]).toMatchObject({ where: { id: 'ep-1', idResponsable: 'med-a' }, data: { idResponsable: 'med-b' } });
    // Ses rendez-vous planifies tombent avec lui.
    expect(prisma.rendezVous.updateMany.mock.calls[0][0]).toMatchObject({ where: { idEpisode: 'ep-1', statut: 'PLANIFIE', idMedecin: 'med-a' }, data: { statut: 'ANNULE' } });
    expect(prisma.orientationEpisode.create.mock.calls[0][0].data).toMatchObject({
      type: 'CHANGEE', idMedecin: 'med-b', idPrecedent: 'med-a', idAuteur: 'agent-1', motif: 'Le Dr Barry est en conge',
    });
    expect(prisma.journalAudit.create.mock.calls[0][0].data).toMatchObject({ action: 'ORIENTATION_CHANGEE', idRessource: 'ep-1' });

    expect(notif('med-a').contenu).toContain('ne vous est plus oriente : il est confie a Dr Fanta Sylla. Motif : Le Dr Barry est en conge.');
    expect(notif('med-a').contenu).toContain('Son rendez-vous avec vous est annule.');
    expect(notif('med-b').contenu).toContain('Il etait oriente vers Dr Amadou Barry');
    const patient = notif('pat-u').contenu as string;
    expect(patient).toBe(
      'Votre rendez-vous avec Dr Amadou Barry est annule. Vous etes maintenant suivi(e) par Dr Fanta Sylla (Pediatrie, Clinique Ymba). '
      + "Ne vous presentez pas chez Dr Amadou Barry. Vous serez prevenu(e) des qu'un rendez-vous sera fixe.",
    );
    // Le motif reste entre soignants.
    expect(patient).not.toContain('conge');
  });

  it('consultation commencee : l accueil ne peut plus, le medecin seul passe la main', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode(consultationOuverte));
    await expect(changerMedecin(accueil, 'ep-1', { idMedecin: 'med-b', motif: 'Avis specialise' }))
      .rejects.toThrow('La consultation a commence : seul Dr Amadou Barry peut passer la main a un confrere.');

    medecinPuisPatient();
    await changerMedecin(drA, 'ep-1', { idMedecin: 'med-b', motif: 'Avis specialise' });
    expect(prisma.orientationEpisode.create.mock.calls[0][0].data).toMatchObject({ type: 'PASSEE', idAuteur: 'med-a' });
    expect(notif('med-b')).toMatchObject({ titre: 'Un confrere vous passe la main' });
    expect(notif('med-b').contenu).toContain('La consultation est deja ouverte : reprenez-la.');
    // Il l a fait lui-meme : on ne le previent pas de son propre geste.
    expect(notif('med-a')).toBeUndefined();
  });

  it('un autre medecin ne peut pas prendre la main a sa place', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode(consultationOuverte));
    await expect(changerMedecin(drC, 'ep-1', { idMedecin: 'med-c', motif: 'Je le prends' })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('annuler l orientation', () => {
  it('impossible une fois la consultation commencee', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode(consultationOuverte));
    await expect(annulerOrientation(drA, 'ep-1', { motif: 'Erreur' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('libere le patient, garde le chemin, previent le medecin et le patient', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    medecinPuisPatient();

    await annulerOrientation(accueil, 'ep-1', { motif: 'Erreur de service' });

    expect(prisma.episodeSoins.updateMany.mock.calls[0][0]).toMatchObject({ where: { idResponsable: 'med-a' }, data: { idResponsable: null } });
    expect(prisma.orientationEpisode.create.mock.calls[0][0].data).toMatchObject({ type: 'ANNULEE', idMedecin: null, idPrecedent: 'med-a' });
    expect(notif('med-a').contenu).toContain('vers vous est annulee. Motif : Erreur de service.');
    expect(notif('pat-u').contenu).toBe(
      "Votre orientation vers Dr Amadou Barry est annulee. Ne vous presentez pas chez Dr Amadou Barry. L'accueil de Clinique Ymba vous indiquera la suite.",
    );
  });
});

describe('ouvrir la consultation', () => {
  it('refuse un confrere quand le patient est oriente vers un autre', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    await expect(ouvrirConsultationDeLEpisode(drC, 'ep-1')).rejects.toThrow(/oriente vers Dr Amadou Barry : lui seul ouvre sa consultation/);
    expect(prisma.consultation.create).not.toHaveBeenCalled();
  });

  it('un patient que personne n attend est pris par le medecin qui ouvre, sous verrou', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode({ idResponsable: null, responsable: null, orientations: [] }));
    prisma.consultation.findFirst.mockResolvedValue(null);
    prisma.consultation.create.mockResolvedValue({ id: 'c-1' });
    prisma.consultation.findUniqueOrThrow.mockResolvedValue({ id: 'c-1' });

    await ouvrirConsultationDeLEpisode(drC, 'ep-1');

    expect(prisma.episodeSoins.updateMany.mock.calls[0][0]).toEqual({ where: { id: 'ep-1', idResponsable: null }, data: { idResponsable: 'med-c' } });
    expect(prisma.orientationEpisode.create.mock.calls[0][0].data).toMatchObject({ type: 'PRISE', idMedecin: 'med-c', idAuteur: 'med-c' });
  });

  it('deux confreres en meme temps : le second perd', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode({ idResponsable: null, responsable: null, orientations: [] }));
    prisma.episodeSoins.updateMany.mockResolvedValue({ count: 0 });
    await expect(ouvrirConsultationDeLEpisode(drC, 'ep-1')).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.consultation.create).not.toHaveBeenCalled();
  });
});

describe('la fiche dit a chacun ce qu il peut faire', () => {
  it.each([
    ['l agent qui a oriente', accueil, { orienter: false, changer: true, annuler: true }],
    ['un autre agent', autreAccueil, { orienter: false, changer: false, annuler: false }],
    ['le responsable de la structure', directeur, { orienter: false, changer: true, annuler: true }],
    ['le medecin lui-meme', drA, { orienter: false, changer: true, annuler: true }],
  ])('%s', async (_nom, user, attendu) => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episode());
    const vue = await getEpisode(user, 'ep-1');
    expect(vue.droitsOrientation).toMatchObject({ ...attendu, consultationCommencee: false });
    expect(vue.orientations).toHaveLength(1);
  });
});
