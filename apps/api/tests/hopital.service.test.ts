// P1 — Hopital (EF-03) : regles metier de l'admission, des episodes et des
// demandes d'analyse. Prisma est simule ; on verifie les decisions, pas SQL.
import {
  annulerDemandeAnalyse,
  creerDemandeAnalyse,
  creerDemandesReparties,
  creerEpisode,
  getEpisode,
  orienter,
  rechercherPatients,
} from '../src/services/hopital.service';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/services/arrivee-labo.service', () => ({
  notifierArriveeDemande: jest.fn().mockResolvedValue(undefined),
  mentionUrgence: jest.fn().mockReturnValue(''),
}));
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn() },
    patientProfile: { findMany: jest.fn(), findUnique: jest.fn() },
    episodeSoins: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    orientationEpisode: { create: jest.fn() },
    journalAudit: { create: jest.fn() },
    structureSante: { findFirst: jest.fn() },
    examen: { findMany: jest.fn() },
    demandeAnalyse: { create: jest.fn(), findFirst: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn() },
    ligneDemandeAnalyse: { createMany: jest.fn() },
    rendezVous: { create: jest.fn(), updateMany: jest.fn() },
    $queryRaw: jest.fn(),
  };
  // Une transaction execute le callback avec le meme client simule.
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/notification.service', () => ({
  notifierSansBloquer: jest.fn().mockResolvedValue(undefined),
  envoyerSmsSimule: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'KÈNÈYA', nomCourt: 'KENEYA', copyright: '©', logoUrl: '', telephone: '', emailContact: '' }),
}));
jest.mock('../src/services/email.service', () => ({ envoyerCourrielLaboratoire: jest.fn().mockResolvedValue(undefined) }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M };
    patientProfile: { findMany: M; findUnique: M };
    episodeSoins: { findFirst: M; create: M; update: M; updateMany: M };
    orientationEpisode: { create: M };
    journalAudit: { create: M };
    structureSante: { findFirst: M };
    examen: { findMany: M };
    demandeAnalyse: { create: M; findFirst: M; findUniqueOrThrow: M; update: M };
    ligneDemandeAnalyse: { createMany: M };
    rendezVous: { create: M; updateMany: M };
    $queryRaw: M;
    $transaction: M;
  };
};
const { notifierSansBloquer, envoyerSmsSimule } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M; envoyerSmsSimule: M };
const { envoyerCourrielLaboratoire } = jest.requireMock('../src/services/email.service') as { envoyerCourrielLaboratoire: M };
const { getIdentitePlateforme } = jest.requireMock('../src/services/parametres.service') as { getIdentitePlateforme: M };

const agent: JwtPayload = { userId: 'agent-1', role: 'AGENT_ACCUEIL', sessionId: 's' } as JwtPayload;
const docteur: JwtPayload = { userId: 'med-1', role: 'MEDECIN', sessionId: 's' } as JwtPayload;

const episodeRow = {
  id: 'ep-1', numero: 'EP-2026-000001', motif: 'Douleurs abdominales', service: null, statut: 'OUVERT', notes: null,
  ouvertLe: new Date(), closLe: null, idPatient: 'pat-1', idStructure: 'struct-A',
  patient: { id: 'pat-1', sexe: 'F', dateNaissance: new Date('1974-01-01'), utilisateur: { prenom: 'Awa', nom: 'Diallo', telephone: '620000000' } },
  structure: { id: 'struct-A', nom: 'Hopital de Kindia', type: 'HOPITAL_PREF', prefecture: 'Kindia' },
  ouvertPar: { id: 'agent-1', prenom: 'Kadiatou', nom: 'Toure', role: 'AGENT_ACCUEIL' },
  idResponsable: null as string | null,
  responsable: null as { id: string; prenom: string; nom: string; role: string } | null,
  demandesAnalyse: [], rendezVous: [] as unknown[], _count: { consultations: 0, demandesAnalyse: 0 },
  orientations: [] as unknown[], consultations: [] as unknown[],
};

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });
  prisma.$queryRaw.mockResolvedValue([{ valeur: 7 }]);
  // Lot O2 : le verrou passe tant que personne n a touche l episode entre-temps.
  prisma.episodeSoins.updateMany.mockResolvedValue({ count: 1 });
  prisma.orientationEpisode.create.mockResolvedValue({});
  prisma.journalAudit.create.mockResolvedValue({});
  notifierSansBloquer.mockResolvedValue(undefined);
  envoyerSmsSimule.mockResolvedValue(undefined);
  getIdentitePlateforme.mockResolvedValue({ nom: 'KÈNÈYA', nomCourt: 'KENEYA', copyright: '©', logoUrl: '', telephone: '', emailContact: '' });
});

describe('rechercherPatients (EF-03-01)', () => {
  it('exige au moins 3 caracteres', async () => {
    await expect(rechercherPatients(agent, 'Di')).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse un agent sans structure', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: null, medecinProfile: null });
    await expect(rechercherPatients(agent, 'Diallo')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('masque le telephone et signale un episode deja ouvert', async () => {
    prisma.patientProfile.findMany.mockResolvedValue([{
      id: 'pat-1', sexe: 'F', dateNaissance: new Date('1974-01-01'), prefecture: 'Kindia',
      utilisateur: { prenom: 'Awa', nom: 'Diallo', telephone: '620123456' },
      episodes: [{ id: 'ep-1', numero: 'EP-2026-000001' }],
    }]);
    const [r] = await rechercherPatients(agent, 'Diallo');
    expect(r.telephoneMasque).toBe('••••••456');
    expect(r.episodeOuvert?.numero).toBe('EP-2026-000001');
    // La recherche ne concerne que les episodes de la structure de l'agent.
    const where = prisma.patientProfile.findMany.mock.calls[0][0].select.episodes.where;
    expect(where.idStructure).toBe('struct-A');
  });
});

describe('creerEpisode (EF-03-02)', () => {
  it('404 si le patient est inconnu', async () => {
    prisma.patientProfile.findUnique.mockResolvedValue(null);
    await expect(creerEpisode(agent, { idPatient: 'x', motif: 'Fievre' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuse un second episode ouvert pour le meme patient dans la structure', async () => {
    prisma.patientProfile.findUnique.mockResolvedValue({ id: 'pat-1', utilisateur: { id: 'u', telephone: '6', prenom: 'Awa' } });
    prisma.episodeSoins.findFirst.mockResolvedValue({ numero: 'EP-2026-000001' });
    await expect(creerEpisode(agent, { idPatient: 'pat-1', motif: 'Fievre' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('numerote l episode, le rattache a la structure de l agent et previent le patient sans detail medical', async () => {
    prisma.patientProfile.findUnique.mockResolvedValue({ id: 'pat-1', utilisateur: { id: 'pat-u', telephone: '6', prenom: 'Awa' } });
    prisma.episodeSoins.findFirst.mockResolvedValue(null);
    prisma.episodeSoins.create.mockResolvedValue(episodeRow);

    const vue = await creerEpisode(agent, { idPatient: 'pat-1', motif: 'Douleurs abdominales' });

    const data = prisma.episodeSoins.create.mock.calls[0][0].data;
    expect(data.numero).toBe(`EP-${new Date().getFullYear()}-000007`);
    expect(data.idStructure).toBe('struct-A');
    expect(data.idOuvertPar).toBe('agent-1');
    expect(vue.patient.nom).toBe('Diallo');
    const notif = notifierSansBloquer.mock.calls[0][0];
    expect(notif.idUtilisateur).toBe('pat-u');
    expect(notif.type).toBe('EPISODE_OUVERT');
    expect(notif.contenu).not.toContain('Douleurs');
  });
});

describe('orienter (EF-03-05)', () => {
  it('exige un medecin ou un service', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    await expect(orienter(agent, 'ep-1', {})).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse un medecin d une autre structure', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.utilisateur.findFirst.mockResolvedValue(null);
    await expect(orienter(agent, 'ep-1', { idMedecin: 'med-x' })).rejects.toBeInstanceOf(ValidationError);
  });

  // Addendum du 2026-09-28 : l'accueil oriente, il ne fixe plus l'heure.
  // Avant, il posait une convocation que le medecin subissait sans connaitre
  // son agenda.
  it('passe l episode EN_COURS et designe le medecin, sans creer de rendez-vous', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.utilisateur.findFirst
      .mockResolvedValueOnce({ id: 'med-1', prenom: 'Ibrahima', nom: 'Camara', role: 'MEDECIN' }) // verification du medecin
      .mockResolvedValueOnce({ id: 'pat-u', telephone: '620000000' });          // utilisateur du patient
    prisma.episodeSoins.update.mockResolvedValue(episodeRow);
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });

    await orienter(agent, 'ep-1', { idMedecin: 'med-1', service: 'Medecine interne' });

    // Lot O2 : pose sous verrou, seulement si personne n a change le medecin entre-temps.
    expect(prisma.episodeSoins.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'ep-1', idResponsable: null },
      data: { statut: 'EN_COURS', idResponsable: 'med-1', service: 'Medecine interne' },
    });
    expect(prisma.orientationEpisode.create.mock.calls[0][0].data).toMatchObject({ type: 'ORIENTEE', idMedecin: 'med-1', idPrecedent: null, idAuteur: 'agent-1' });
    // Le patient sait qui l attend, et ou.
    const pourPatient = notifierSansBloquer.mock.calls.find((c: unknown[]) => (c[0] as { idUtilisateur: string }).idUtilisateur === 'pat-u');
    expect(pourPatient![0].contenu).toContain('Dr Ibrahima Camara (Medecine interne) a Hopital de Kindia');
    expect(prisma.rendezVous.create).not.toHaveBeenCalled();
    // Aucune heure n'etant fixee, aucun SMS n'annonce de rendez-vous : le
    // patient ne doit pas se deplacer pour un creneau qui n'existe pas.
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  // Reorienter apres un medecin qui a termine annule ce qui restait planifie
  // avec lui : un patient ne peut pas etre attendu par deux medecins.
  it('apres un medecin qui a termine, annule ses rendez-vous encore planifies', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue({
      ...episodeRow, idResponsable: 'med-1', responsable: { id: 'med-1', prenom: 'I', nom: 'C', role: 'MEDECIN' },
      consultations: [{ statut: 'TERMINEE', idMedecinValideur: 'med-1' }],
    });
    prisma.utilisateur.findFirst
      .mockResolvedValueOnce({ id: 'med-2', prenom: 'A', nom: 'B', role: 'MEDECIN' })
      .mockResolvedValueOnce({ id: 'pat-u', telephone: '620000000' });
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });

    await orienter(agent, 'ep-1', { idMedecin: 'med-2' });

    expect(prisma.rendezVous.updateMany.mock.calls[0][0]).toMatchObject({
      where: { idEpisode: 'ep-1', statut: 'PLANIFIE', idMedecin: 'med-1' },
      data: { statut: 'ANNULE' },
    });
    expect(prisma.orientationEpisode.create.mock.calls[0][0].data).toMatchObject({ idMedecin: 'med-2', idPrecedent: 'med-1' });
  });

  // Le medecin doit savoir qu'il lui revient de poser le creneau.
  it('demande au medecin de fixer le rendez-vous', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.utilisateur.findFirst
      .mockResolvedValueOnce({ id: 'med-1', prenom: 'Ibrahima', nom: 'Camara', role: 'MEDECIN' })
      .mockResolvedValueOnce({ id: 'pat-u', telephone: '620000000' });
    prisma.episodeSoins.update.mockResolvedValue(episodeRow);
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });

    await orienter(agent, 'ep-1', { idMedecin: 'med-1' });

    const pourMedecin = notifierSansBloquer.mock.calls.find((c: unknown[]) =>
      (c[0] as { idUtilisateur: string }).idUtilisateur === 'med-1'
    );
    expect(pourMedecin![0].contenu).toMatch(/rendez-vous/i);
  });

  // Le defaut constate en usage : l'orientation s'ecrivait bien, mais personne
  // ne prevenait le medecin. Le patient etait envoye vers quelqu'un qui ne le
  // voyait pas arriver. Ce test verrouille l'avertissement.
  it('previent le medecin, avec le lien vers ses orientations', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.utilisateur.findFirst
      .mockResolvedValueOnce({ id: 'med-1', prenom: 'Ibrahima', nom: 'Camara', role: 'MEDECIN' })
      .mockResolvedValueOnce({ id: 'pat-u', telephone: '620000000' });
    prisma.episodeSoins.update.mockResolvedValue(episodeRow);
    prisma.rendezVous.create.mockResolvedValue({});
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });

    await orienter(agent, 'ep-1', { idMedecin: 'med-1', prevuLe: '2026-09-22T09:00:00+00:00' });

    const pourMedecin = notifierSansBloquer.mock.calls.find((c: unknown[]) =>
      (c[0] as { idUtilisateur: string }).idUtilisateur === 'med-1'
    );
    expect(pourMedecin).toBeDefined();
    expect(pourMedecin![0]).toMatchObject({
      idUtilisateur: 'med-1',
      type: 'ORIENTATION',
      // Sans ce lien, le medecin est prevenu mais ne sait pas ou regarder.
      lienAction: '/medecin/orientations',
    });
    // Le patient reste prevenu de son cote : les deux notifications coexistent.
    expect(notifierSansBloquer.mock.calls.some((c: unknown[]) =>
      (c[0] as { idUtilisateur: string }).idUtilisateur === 'pat-u'
    )).toBe(true);
  });

  // Orienter vers un service sans nommer de medecin reste possible : il n'y a
  // alors personne a prevenir, et cela ne doit pas echouer.
  it('n envoie pas de notification medecin quand aucun medecin n est designe', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.utilisateur.findFirst.mockResolvedValueOnce({ id: 'pat-u', telephone: '620000000' });
    prisma.episodeSoins.update.mockResolvedValue(episodeRow);
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });

    await orienter(agent, 'ep-1', { service: 'Medecine interne' });

    expect(notifierSansBloquer.mock.calls.every((c: unknown[]) =>
      (c[0] as { idUtilisateur: string }).idUtilisateur !== 'med-1'
    )).toBe(true);
  });
});

// ── L'accueil ne lit plus de valeurs d'analyse (addendum, point 9) ────
//
// Fermer la route `/demandes-analyse/:id` ne suffisait pas : la fiche
// d'episode porte les memes lignes et leurs resultats, et elle reste ouverte a
// l'accueil — c'est son ecran de travail. Sans masquage, le droit retire d'un
// cote revenait par l'autre.
describe('getEpisode : valeurs masquees pour l accueil', () => {
  const avecResultats = {
    ...episodeRow,
    demandesAnalyse: [{
      id: 'da-1', numero: 'DA-2026-000001', urgence: 'ROUTINE', statut: 'VALIDEE',
      indicationClinique: 'Suspicion d anemie', consignesPatient: null,
      creeLe: new Date(), transmiseLe: new Date(), annuleeLe: null, motifAnnulation: null,
      lieuPrelevement: null, creneauPrelevement: null, recueLe: null, preleveeLe: null,
      valideeLe: new Date(), commentaireLaboratoire: 'Anemie moderee',
      commentaireMedecin: 'Rien d inquietant', diffuseePatientLe: new Date(),
      idEpisode: 'ep-1', idPatient: 'pat-1',
      episode: { numero: 'EP-2026-000001' },
      patient: { id: 'pat-1', utilisateur: { prenom: 'Awa', nom: 'Diallo' } },
      prescripteur: { id: 'med-1', prenom: 'D', nom: 'C', role: 'MEDECIN' },
      laboratoire: { id: 'labo-A', nom: 'Labo Kindia', type: 'LABORATOIRE', prefecture: 'Kindia' },
      valideur: { id: 'bio-1', prenom: 'A', nom: 'C', role: 'TECHNICIEN_LABO' },
      liberePar: { id: 'med-1', prenom: 'D', nom: 'C', role: 'MEDECIN' },
      echantillons: [],
      lignes: [{
        id: 'li-1', commentaire: null,
        examen: { id: 'ex-hb', codeLoinc: '718-7', libelle: 'Hemoglobine', categorie: 'HEMATOLOGIE', specimen: 'SANG', unite: 'g/dL', aJeun: false, consignes: null, prixGnf: null, refMin: 12, refMax: 17, refTexte: null, critiqueMin: 7, critiqueMax: 20 },
        resultat: {
          id: 'res-1', valeur: '6', valeurNumerique: 6, unite: 'g/dL', refMin: 12, refMax: 17,
          refTexte: null, interpretation: 'CRITIQUE', commentaire: null, saisiLe: new Date(),
          saisiPar: { id: 'tech-1', prenom: 'S', nom: 'C', role: 'TECHNICIEN_LABO' }, echantillon: null,
        },
      }],
      _count: { alertesCritiques: 0 },
    }],
  };

  it('rend la demande et ses examens, mais aucune valeur', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(avecResultats);

    const vue = await getEpisode(agent, 'ep-1');
    const [d] = vue.demandesAnalyse;

    // Il garde de quoi travailler : le numero, le statut, les examens demandes.
    expect(d!.numero).toBe('DA-2026-000001');
    expect(d!.lignes[0]!.examen.libelle).toBe('Hemoglobine');
    // Mais pas la valeur, ni les conclusions.
    expect(d!.lignes[0]!.resultat).toBeNull();
    expect(d!.commentaireLaboratoire).toBeNull();
    expect(d!.commentaireMedecin).toBeNull();
    expect(d!.libereePar).toBeNull();
  });

  it('ne masque rien pour le medecin', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(avecResultats);
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });

    const vue = await getEpisode(docteur, 'ep-1');
    const [d] = vue.demandesAnalyse;

    expect(d!.lignes[0]!.resultat?.valeur).toBe('6');
    expect(d!.commentaireMedecin).toBe('Rien d inquietant');
  });
});

describe('creerDemandeAnalyse (EF-03-03 / EF-03-04)', () => {
  const demandeRow = {
    id: 'da-1', numero: 'DA-2026-000007', urgence: 'ROUTINE', statut: 'TRANSMISE', indicationClinique: null, consignesPatient: 'x',
    creeLe: new Date(), transmiseLe: new Date(), annuleeLe: null, motifAnnulation: null, idEpisode: 'ep-1',
    episode: { numero: 'EP-2026-000001' }, patient: { id: 'pat-1', utilisateur: { prenom: 'Awa', nom: 'Diallo' } },
    prescripteur: { id: 'agent-1', prenom: 'K', nom: 'T', role: 'AGENT_ACCUEIL' },
    laboratoire: { id: 'labo-1', nom: 'Labo Kindia', type: 'LABORATOIRE', prefecture: 'Kindia' },
    lignes: [], echantillons: [], valideur: null, _count: { alertesCritiques: 0 },
  };

  it('refuse un laboratoire inconnu ou inactif', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.structureSante.findFirst.mockResolvedValue(null);
    await expect(creerDemandeAnalyse(agent, 'ep-1', { idLaboratoire: 'x', examens: [{ idExamen: 'e1' }] })).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse un examen hors referentiel', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.structureSante.findFirst.mockResolvedValue({ id: 'labo-1', nom: 'Labo', adresse: null, prefecture: 'Kindia', telephone: null });
    prisma.examen.findMany.mockResolvedValue([]);
    await expect(creerDemandeAnalyse(agent, 'ep-1', { idLaboratoire: 'labo-1', examens: [{ idExamen: 'inconnu' }] })).rejects.toBeInstanceOf(ValidationError);
  });

  it('genere les consignes (a jeun, urines) et transmet au laboratoire', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.structureSante.findFirst.mockResolvedValue({ id: 'labo-1', nom: 'Labo Kindia', adresse: 'Route de Mamou', prefecture: 'Kindia', telephone: '622' });
    prisma.examen.findMany.mockResolvedValue([
      { id: 'e-gly', aJeun: true, consignes: null, specimen: 'SANG' },
      { id: 'e-ecbu', aJeun: false, consignes: 'Urines du matin, milieu du jet.', specimen: 'URINE' },
    ]);
    prisma.demandeAnalyse.create.mockResolvedValue({ id: 'da-1' });
    prisma.demandeAnalyse.findUniqueOrThrow.mockResolvedValue(demandeRow);
    prisma.episodeSoins.update.mockResolvedValue(episodeRow);
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'pat-u', prenom: 'Awa', nom: 'Diallo', email: 'awa@exemple.gn', langue: 'fr' });

    await creerDemandeAnalyse(agent, 'ep-1', { idLaboratoire: 'labo-1', urgence: 'URGENT', examens: [{ idExamen: 'e-gly' }, { idExamen: 'e-ecbu', commentaire: 'controle' }] });

    const data = prisma.demandeAnalyse.create.mock.calls[0][0].data;
    expect(data.numero).toBe(`DA-${new Date().getFullYear()}-000007`);
    expect(data.statut).toBe('TRANSMISE');
    expect(data.urgence).toBe('URGENT');
    expect(data.consignesPatient).toMatch(/a jeun/i);
    expect(data.consignesPatient).toMatch(/urine/i);
    expect(data.consignesPatient).toContain('Urines du matin, milieu du jet.');
    // S3 : les lignes a leur niveau, pour que leur commentaire soit chiffre.
    expect(data).not.toHaveProperty('lignes');
    expect(prisma.ligneDemandeAnalyse.createMany.mock.calls[0][0].data).toEqual([
      { idDemande: 'da-1', idExamen: 'e-gly', commentaire: null },
      { idDemande: 'da-1', idExamen: 'e-ecbu', commentaire: 'controle' },
    ]);
    // L'episode passe EN_COURS des la premiere demande.
    expect(prisma.episodeSoins.update.mock.calls[0][0].data.statut).toBe('EN_COURS');
    // Patient informe du lieu, jamais des examens.
    const notif = notifierSansBloquer.mock.calls[0][0];
    expect(notif.contenu).toContain('Labo Kindia');
    expect(notif.contenu).not.toMatch(/glyc/i);
    // Jamais de SMS : un courriel qui ne dit pas qu'il s'agit d'analyses.
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
    expect(envoyerCourrielLaboratoire).toHaveBeenCalledTimes(1);
    expect(envoyerCourrielLaboratoire.mock.calls[0][0]).toEqual({
      type: 'INFORMATION', destinataire: 'awa@exemple.gn', prenomNom: 'Awa Diallo', langue: 'fr',
    });
  });

  it('sans e-mail : la notification invite le patient a en ajouter une, aucun courriel', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.structureSante.findFirst.mockResolvedValue({ id: 'labo-1', nom: 'Labo Kindia', adresse: null, prefecture: 'Kindia', telephone: null });
    prisma.examen.findMany.mockResolvedValue([{ id: 'e-gly', aJeun: true, consignes: null, specimen: 'SANG' }]);
    prisma.demandeAnalyse.create.mockResolvedValue({ id: 'da-1' });
    prisma.demandeAnalyse.findUniqueOrThrow.mockResolvedValue(demandeRow);
    prisma.episodeSoins.update.mockResolvedValue(episodeRow);
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'pat-u', prenom: 'Awa', nom: 'Diallo', email: null, langue: 'fr' });

    await creerDemandeAnalyse(agent, 'ep-1', { idLaboratoire: 'labo-1', urgence: 'ROUTINE', examens: [{ idExamen: 'e-gly' }] });

    expect(notifierSansBloquer.mock.calls[0][0].contenu).toMatch(/adresse e-mail/);
    expect(envoyerCourrielLaboratoire).not.toHaveBeenCalled();
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });
});

// A Donka, le laboratoire de l'hopital ne fait pas un des examens : il fait
// les autres, un laboratoire de la plateforme fait celui-la (2026-11-23).
describe('creerDemandesReparties : une prescription, plusieurs laboratoires', () => {
  const ligne = (id: string, numero: string, idLabo: string, nomLabo: string) => ({
    id, numero, urgence: 'ROUTINE', statut: 'TRANSMISE', indicationClinique: 'Fievre', consignesPatient: 'x',
    creeLe: new Date(), transmiseLe: new Date(), annuleeLe: null, motifAnnulation: null, idEpisode: 'ep-1',
    episode: { numero: 'EP-2026-000001' }, patient: { id: 'pat-1', utilisateur: { prenom: 'Awa', nom: 'Diallo' } },
    prescripteur: { id: 'med-1', prenom: 'K', nom: 'T', role: 'MEDECIN' },
    laboratoire: { id: idLabo, nom: nomLabo, type: 'LABORATOIRE', prefecture: 'Conakry' },
    lignes: [], echantillons: [], valideur: null, _count: { alertesCritiques: 0 },
  });
  const LABOS: Record<string, unknown> = {
    donka: { id: 'donka', nom: 'CHU Donka', adresse: null, prefecture: 'Conakry', telephone: null },
    prive: { id: 'prive', nom: 'Labo Prive Ratoma', adresse: 'Ratoma', prefecture: 'Conakry', telephone: '621' },
  };
  const DTO = {
    indicationClinique: 'Fievre',
    envois: [
      { idLaboratoire: 'donka', examens: [{ idExamen: 'e-nfs' }, { idExamen: 'e-gly' }] },
      { idLaboratoire: 'prive', examens: [{ idExamen: 'e-pcr', commentaire: 'urgent' }] },
    ],
  };

  beforeEach(() => {
    prisma.episodeSoins.findFirst.mockResolvedValue(episodeRow);
    prisma.structureSante.findFirst.mockImplementation(({ where }: { where: { id: string } }) => Promise.resolve(LABOS[where.id] ?? null));
    prisma.examen.findMany.mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
      Promise.resolve(where.id.in.map((id) => ({ id, aJeun: id === 'e-gly', consignes: null, specimen: 'SANG' }))));
    const lues: Record<string, unknown> = {
      'da-1': ligne('da-1', 'DA-2026-000007', 'donka', 'CHU Donka'),
      'da-2': ligne('da-2', 'DA-2026-000008', 'prive', 'Labo Prive Ratoma'),
    };
    prisma.demandeAnalyse.create.mockResolvedValueOnce({ id: 'da-1' }).mockResolvedValueOnce({ id: 'da-2' });
    prisma.demandeAnalyse.findUniqueOrThrow.mockImplementation(({ where }: { where: { id: string } }) => Promise.resolve(lues[where.id]));
    prisma.episodeSoins.update.mockResolvedValue(episodeRow);
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'pat-u', prenom: 'Awa', nom: 'Diallo', email: 'awa@exemple.gn', langue: 'fr' });
  });

  it('une demande par laboratoire, chacune avec ses examens, dans le meme episode', async () => {
    const r = await creerDemandesReparties(docteur, 'ep-1', DTO);

    expect(r.map((d) => d.numero)).toEqual(['DA-2026-000007', 'DA-2026-000008']);
    const [donka, prive] = prisma.demandeAnalyse.create.mock.calls.map((c) => c[0].data);
    expect(donka.idLaboratoire).toBe('donka');
    const [lignesDonka, lignesPrive] = prisma.ligneDemandeAnalyse.createMany.mock.calls.map((c) => c[0].data);
    expect(lignesDonka.map((l: { idDemande: string; idExamen: string }) => `${l.idDemande} ${l.idExamen}`)).toEqual(['da-1 e-nfs', 'da-1 e-gly']);
    expect(prive.idLaboratoire).toBe('prive');
    expect(lignesPrive).toEqual([{ idDemande: 'da-2', idExamen: 'e-pcr', commentaire: 'urgent' }]);
    for (const d of [donka, prive]) {
      expect(d.idEpisode).toBe('ep-1');
      expect(d.idPrescripteur).toBe('med-1');
      expect(d.indicationClinique).toBe('Fievre');
    }
    // Les consignes suivent les examens de chaque laboratoire
    expect(donka.consignesPatient).toMatch(/a jeun/i);
    expect(prive.consignesPatient).not.toMatch(/a jeun/i);
    // Tout dans une seule transaction
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('chaque laboratoire est prevenu de la demande qui lui arrive (lot O1)', async () => {
    const { notifierArriveeDemande } = jest.requireMock('../src/services/arrivee-labo.service') as { notifierArriveeDemande: jest.Mock };
    const r = await creerDemandesReparties(docteur, 'ep-1', DTO);
    expect(notifierArriveeDemande.mock.calls.map((c) => c[1].numero)).toEqual(r.map((d) => d.numero));
    // Le laboratoire prevenu est celui de chaque demande creee.
    const crees = prisma.demandeAnalyse.create.mock.calls.map((c) => c[0].data.idLaboratoire);
    expect(notifierArriveeDemande.mock.calls.map((c) => c[0])).toEqual(crees);
  });

  it('le patient apprend ou aller pour chaque laboratoire, et recoit un seul courriel', async () => {
    await creerDemandesReparties(docteur, 'ep-1', DTO);
    const lieux = notifierSansBloquer.mock.calls.map((c) => c[0].contenu as string);
    expect(lieux).toHaveLength(2);
    expect(lieux[0]).toContain('CHU Donka');
    expect(lieux[1]).toContain('Labo Prive Ratoma');
    expect(envoyerCourrielLaboratoire).toHaveBeenCalledTimes(1);
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  it("un laboratoire hors plateforme ou inactif : rien n'est cree", async () => {
    const dto = { envois: [DTO.envois[0], { idLaboratoire: 'inconnu', examens: [{ idExamen: 'e-pcr' }] }] };
    await expect(creerDemandesReparties(docteur, 'ep-1', dto)).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.demandeAnalyse.create).not.toHaveBeenCalled();
  });

  it('refuse un examen envoye deux fois, un laboratoire repete, ou un seul envoi', async () => {
    const double = { envois: [DTO.envois[0], { idLaboratoire: 'prive', examens: [{ idExamen: 'e-nfs' }] }] };
    const repete = { envois: [DTO.envois[0], { idLaboratoire: 'donka', examens: [{ idExamen: 'e-pcr' }] }] };
    const seul = { envois: [DTO.envois[0]] };
    for (const dto of [double, repete, seul]) {
      await expect(creerDemandesReparties(docteur, 'ep-1', dto)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(prisma.demandeAnalyse.create).not.toHaveBeenCalled();
  });

  it('refuse un episode termine', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue({ ...episodeRow, statut: 'CLOS' });
    await expect(creerDemandesReparties(docteur, 'ep-1', DTO)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('annulerDemandeAnalyse', () => {
  it('refuse d annuler une demande deja prelevee', async () => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue({ id: 'da-1', statut: 'PRELEVEE' });
    await expect(annulerDemandeAnalyse(agent, 'da-1', 'Erreur')).rejects.toBeInstanceOf(ConflictError);
  });
});
