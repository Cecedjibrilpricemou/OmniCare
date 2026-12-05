// Lot O1 (2026-12-05) : confier une demande d'analyses a un laborantin.
//
// Ce que ce fichier tient :
//   - le laboratoire qui recoit une demande est prevenu : responsable et
//     accueil, ou a defaut les laborantins ;
//   - le responsable ou l'accueil confie a un laborantin de la structure ;
//     la passer a un autre demande un motif, et l'ancien est prevenu ;
//   - deux personnes qui confient en meme temps : un gagnant, un perdant ;
//   - un laborantin prend une demande que personne n'a, jamais celle d'un autre ;
//   - seul le laborantin designe saisit et valide ;
//   - le patient ne voit pas qui s'occupe de ses analyses.
import {
  confierDemande,
  fileDesDemandes,
  laborantins,
  prendreDemande,
  saisirResultats,
  validerResultats,
} from '../src/services/laboratoire.service';
import { lienDemande, notifierArriveeDemande } from '../src/services/arrivee-labo.service';
import { versDemandeViewPatient } from '../src/services/hopital.service';
import { confierDemandeSchema } from '../src/validators/api.schemas';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    structureSante: { findUnique: jest.fn() },
    demandeAnalyse: { findFirst: jest.fn(), findUniqueOrThrow: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
    attributionDemandeAnalyse: { create: jest.fn() },
    resultatAnalyse: { upsert: jest.fn() },
    alerteResultatCritique: { create: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/notification.service', () => ({
  notifierSansBloquer: jest.fn().mockResolvedValue(undefined),
  envoyerSmsSimule: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'KÈNÈYA', nomCourt: 'KENEYA' }),
}));
jest.mock('../src/services/metiers.service', () => ({ aLaPermission: jest.fn().mockResolvedValue(true) }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M; findMany: M };
    structureSante: { findUnique: M };
    demandeAnalyse: { findFirst: M; findUniqueOrThrow: M; findMany: M; update: M; updateMany: M; count: M; groupBy: M };
    attributionDemandeAnalyse: { create: M };
    resultatAnalyse: { upsert: M };
    alerteResultatCritique: { create: M };
    journalAudit: { create: M };
    $transaction: M;
  };
};
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const { aLaPermission } = jest.requireMock('../src/services/metiers.service') as { aLaPermission: M };

const responsable = { userId: 'admin-1', role: 'ADMIN_STRUCTURE', sessionId: 's' } as JwtPayload;
const accueil = { userId: 'acc-1', role: 'AGENT_ACCUEIL', sessionId: 's' } as JwtPayload;
const awa = { userId: 'tech-awa', role: 'TECHNICIEN_LABO', sessionId: 's' } as JwtPayload;
const moussa = { userId: 'tech-moussa', role: 'TECHNICIEN_LABO', sessionId: 's' } as JwtPayload;

const personne = (id: string, prenom: string, role = 'TECHNICIEN_LABO') => ({ id, prenom, nom: 'Bah', role });
const hb = { id: 'ex-hb', codeLoinc: '718-7', libelle: 'Hemoglobine', categorie: 'HEMATOLOGIE', specimen: 'SANG', unite: 'g/dL', aJeun: false, consignes: null, prixGnf: null, refMin: 12, refMax: 17, refTexte: null, critiqueMin: 7, critiqueMax: 20 };

function demande(extra: Record<string, unknown> = {}) {
  return {
    id: 'da-1', numero: 'DA-2026-000001', urgence: 'URGENT', statut: 'RECUE', indicationClinique: null, consignesPatient: null,
    creeLe: new Date(), transmiseLe: new Date(), annuleeLe: null, motifAnnulation: null,
    lieuPrelevement: null, creneauPrelevement: null, recueLe: null, preleveeLe: null, valideeLe: null,
    commentaireLaboratoire: null, commentaireMedecin: null, diffuseePatientLe: null,
    idEpisode: 'ep-1', idPatient: 'pat-1', idPrescripteur: 'med-1', idLaboratoire: 'labo-A', idValideur: null,
    idLaborantin: null, laborantin: null, confieeLe: null, attributions: [], redirections: [],
    episode: { numero: 'EP-1' },
    patient: { id: 'pat-1', utilisateur: { prenom: 'Fanta', nom: 'Camara' } },
    prescripteur: personne('med-1', 'Dr Sow', 'MEDECIN'),
    laboratoire: { id: 'labo-A', nom: 'Labo Kindia', type: 'LABORATOIRE', prefecture: 'Kindia' },
    valideur: null, liberePar: null, echantillons: [],
    lignes: [{ id: 'li-hb', commentaire: null, examen: hb, resultat: null }],
    _count: { alertesCritiques: 0 },
    ...extra,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'labo-A', prenom: 'Fatou', nom: 'Diallo' });
  prisma.utilisateur.findFirst.mockResolvedValue({ id: 'tech-awa', prenom: 'Awa', nom: 'Bah' });
  prisma.demandeAnalyse.findFirst.mockResolvedValue(demande());
  prisma.demandeAnalyse.findUniqueOrThrow.mockResolvedValue(demande({ idLaborantin: 'tech-awa', laborantin: personne('tech-awa', 'Awa') }));
  prisma.demandeAnalyse.updateMany.mockResolvedValue({ count: 1 });
  prisma.demandeAnalyse.update.mockResolvedValue(demande({ statut: 'EN_ANALYSE' }));
  prisma.attributionDemandeAnalyse.create.mockResolvedValue({});
  prisma.journalAudit.create.mockResolvedValue({});
  aLaPermission.mockResolvedValue(true);
});

describe('le laboratoire est prevenu de ce qui lui arrive', () => {
  const arrivee = { id: 'da-1', numero: 'DA-1', urgence: 'URGENT' as const, patient: 'Fanta Camara', prescripteur: 'Dr Sow', idEpisode: 'ep-1' };

  it('le responsable et l accueil, chacun avec le lien de son espace', async () => {
    prisma.structureSante.findUnique.mockResolvedValue({ type: 'LABORATOIRE' });
    prisma.utilisateur.findMany.mockResolvedValueOnce([{ id: 'admin-1', role: 'ADMIN_STRUCTURE' }, { id: 'acc-1', role: 'AGENT_ACCUEIL' }]);
    await notifierArriveeDemande('labo-A', arrivee);
    const avis = notifierSansBloquer.mock.calls.map((c) => c[0]);
    expect(avis.map((a) => a.idUtilisateur)).toEqual(['admin-1', 'acc-1']);
    expect(avis[0].titre).toBe("Nouvelle demande d'analyses");
    expect(avis[0].contenu).toBe('DA-1 — Fanta Camara (urgent). Prescrite par Dr Sow. Confiez-la a un laborantin.');
    expect(avis[0].lienAction).toBe('/laboratoire/demandes/da-1');
    expect(avis[1].lienAction).toBe('/hopital/laboratoire/demandes/da-1');
  });

  it('un accueil dont le metier retire le laboratoire n est pas prevenu', async () => {
    prisma.structureSante.findUnique.mockResolvedValue({ type: 'CLINIQUE' });
    prisma.utilisateur.findMany.mockResolvedValueOnce([{ id: 'admin-1', role: 'ADMIN_STRUCTURE' }, { id: 'acc-1', role: 'AGENT_ACCUEIL' }]);
    aLaPermission.mockResolvedValue(false);
    await notifierArriveeDemande('labo-A', arrivee);
    expect(notifierSansBloquer.mock.calls.map((c) => c[0].idUtilisateur)).toEqual(['admin-1']);
  });

  it('sans responsable ni accueil, les laborantins : la demande n arrive jamais sans que personne le sache', async () => {
    prisma.structureSante.findUnique.mockResolvedValue({ type: 'LABORATOIRE' });
    prisma.utilisateur.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'tech-awa', role: 'TECHNICIEN_LABO' }]);
    await notifierArriveeDemande('labo-A', arrivee, 'Labo Conakry');
    const [avis] = notifierSansBloquer.mock.calls.map((c) => c[0]);
    expect(avis.idUtilisateur).toBe('tech-awa');
    expect(avis.titre).toBe("Demande d'analyses renvoyee vers vous");
    expect(avis.contenu).toContain('Renvoyee par Labo Conakry.');
    expect(avis.contenu).toContain('prenez-la depuis la file');
  });

  it('le lien suit l espace de chacun', () => {
    expect(lienDemande('TECHNICIEN_LABO', 'CHU', 'd')).toBe('/laboratoire/demandes/d');
    expect(lienDemande('ADMIN_STRUCTURE', 'LABORATOIRE', 'd')).toBe('/laboratoire/demandes/d');
    expect(lienDemande('ADMIN_STRUCTURE', 'CHU', 'd')).toBe('/hopital/laboratoire/demandes/d');
    expect(lienDemande('AGENT_ACCUEIL', 'LABORATOIRE', 'd')).toBe('/hopital/laboratoire/demandes/d');
  });
});

describe('confier une demande', () => {
  it('l accueil confie : le laborantin est pose, le chemin garde, le laborantin prevenu', async () => {
    const vue = await confierDemande(accueil, 'da-1', { idLaborantin: 'tech-awa' });
    expect(prisma.demandeAnalyse.updateMany.mock.calls[0][0].where).toEqual({ id: 'da-1', idLaborantin: null, statut: { in: ['TRANSMISE', 'RECUE', 'PRELEVEE', 'EN_ANALYSE'] } });
    expect(prisma.attributionDemandeAnalyse.create.mock.calls[0][0].data).toEqual({ idDemande: 'da-1', idLaborantin: 'tech-awa', idPrecedent: null, idAuteur: 'acc-1', motif: null });
    const [avis] = notifierSansBloquer.mock.calls.map((c) => c[0]);
    expect(avis.idUtilisateur).toBe('tech-awa');
    expect(avis.contenu).toBe('DA-2026-000001 — Fanta Camara (urgent). Confiee par Fatou Diallo. Elle est dans « Mes demandes ».');
    expect(vue.laborantin?.id).toBe('tech-awa');
    expect(prisma.journalAudit.create.mock.calls[0][0].data.action).toBe('DEMANDE_ANALYSE_CONFIEE');
  });

  it('la passer a un autre demande un motif', async () => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande({ idLaborantin: 'tech-moussa', laborantin: personne('tech-moussa', 'Moussa') }));
    await expect(confierDemande(responsable, 'da-1', { idLaborantin: 'tech-awa' })).rejects.toBeInstanceOf(ValidationError);
    await expect(confierDemande(responsable, 'da-1', { idLaborantin: 'tech-awa', motif: ' ' })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.demandeAnalyse.updateMany).not.toHaveBeenCalled();
  });

  it('avec un motif, l ancien est prevenu qu il n a plus rien a faire', async () => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande({ idLaborantin: 'tech-moussa', laborantin: personne('tech-moussa', 'Moussa') }));
    await confierDemande(responsable, 'da-1', { idLaborantin: 'tech-awa', motif: 'Moussa est malade' });
    expect(prisma.attributionDemandeAnalyse.create.mock.calls[0][0].data).toMatchObject({ idPrecedent: 'tech-moussa', motif: 'Moussa est malade' });
    const [, ancien] = notifierSansBloquer.mock.calls.map((c) => c[0]);
    expect(ancien.idUtilisateur).toBe('tech-moussa');
    expect(ancien.contenu).toBe("La demande DA-2026-000001 (Fanta Camara) ne vous est plus confiee : elle passe a Awa Bah. Motif : Moussa est malade. Vous n'avez plus rien a faire pour elle.");
  });

  it('deux personnes en meme temps : la seconde est refusee', async () => {
    prisma.demandeAnalyse.updateMany.mockResolvedValue({ count: 0 });
    await expect(confierDemande(accueil, 'da-1', { idLaborantin: 'tech-awa' })).rejects.toBeInstanceOf(ConflictError);
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('seulement a un laborantin de ce laboratoire', async () => {
    prisma.utilisateur.findFirst.mockResolvedValue(null);
    await expect(confierDemande(accueil, 'da-1', { idLaborantin: 'tech-ailleurs' })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.utilisateur.findFirst.mock.calls[0][0].where).toMatchObject({ idStructure: 'labo-A', role: 'TECHNICIEN_LABO', estActif: true });
  });

  it('ni un laborantin, ni une demande terminee', async () => {
    await expect(confierDemande(awa, 'da-1', { idLaborantin: 'tech-moussa' })).rejects.toBeInstanceOf(ForbiddenError);
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande({ statut: 'VALIDEE' }));
    await expect(confierDemande(accueil, 'da-1', { idLaborantin: 'tech-awa' })).rejects.toBeInstanceOf(ConflictError);
  });

  it('le motif se valide aussi a l entree', () => {
    expect(confierDemandeSchema.safeParse({ idLaborantin: 'tech-awa' }).success).toBe(true);
    expect(confierDemandeSchema.safeParse({ idLaborantin: 'tech-awa', motif: 'x'.repeat(501) }).success).toBe(false);
    expect(confierDemandeSchema.safeParse({ idLaborantin: 'tech-awa', autre: 1 }).success).toBe(false);
  });
});

describe('prendre une demande (la nuit, sans accueil)', () => {
  it('une demande que personne n a devient la sienne', async () => {
    await prendreDemande(awa, 'da-1');
    expect(prisma.demandeAnalyse.updateMany.mock.calls[0][0].where).toMatchObject({ id: 'da-1', idLaborantin: null });
    expect(prisma.attributionDemandeAnalyse.create.mock.calls[0][0].data).toMatchObject({ idLaborantin: 'tech-awa', idAuteur: 'tech-awa' });
  });

  it('jamais celle d un autre : il faut voir le responsable', async () => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande({ idLaborantin: 'tech-moussa', laborantin: personne('tech-moussa', 'Moussa') }));
    await expect(prendreDemande(awa, 'da-1')).rejects.toThrow('Cette demande est deja confiee a Moussa Bah. Voyez le responsable pour la changer.');
  });

  it('un collegue l a prise juste avant : refuse', async () => {
    prisma.demandeAnalyse.updateMany.mockResolvedValue({ count: 0 });
    await expect(prendreDemande(awa, 'da-1')).rejects.toBeInstanceOf(ConflictError);
  });

  it('seul un laborantin prend', async () => {
    await expect(prendreDemande(accueil, 'da-1')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('seul le laborantin designe saisit et valide', () => {
  it('un autre laborantin est refuse, avec le nom de celui qui l a', async () => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande({ statut: 'PRELEVEE', idLaborantin: 'tech-awa', laborantin: personne('tech-awa', 'Awa') }));
    await expect(saisirResultats(moussa, 'da-1', { resultats: [{ idLigne: 'li-hb', valeur: '13' }] }))
      .rejects.toThrow('Cette demande est confiee a Awa Bah : lui seul saisit et valide.');
    expect(prisma.resultatAnalyse.upsert).not.toHaveBeenCalled();
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande({ statut: 'EN_ANALYSE', idLaborantin: 'tech-awa', laborantin: personne('tech-awa', 'Awa'), lignes: [{ id: 'li-hb', commentaire: null, examen: hb, resultat: { id: 'r', interpretation: 'NORMAL' } }] }));
    await expect(validerResultats(moussa, 'da-1', {})).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('le laborantin designe saisit sans geste de plus', async () => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande({ statut: 'PRELEVEE', idLaborantin: 'tech-awa', laborantin: personne('tech-awa', 'Awa') }));
    await saisirResultats(awa, 'da-1', { resultats: [{ idLigne: 'li-hb', valeur: '13' }] });
    expect(prisma.attributionDemandeAnalyse.create).not.toHaveBeenCalled();
    expect(prisma.resultatAnalyse.upsert).toHaveBeenCalled();
  });

  it('une demande que personne n a devient celle du laborantin qui saisit', async () => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande({ statut: 'PRELEVEE' }));
    await saisirResultats(awa, 'da-1', { resultats: [{ idLigne: 'li-hb', valeur: '13' }] });
    expect(prisma.attributionDemandeAnalyse.create.mock.calls[0][0].data).toMatchObject({ idLaborantin: 'tech-awa', idAuteur: 'tech-awa' });
    expect(prisma.resultatAnalyse.upsert).toHaveBeenCalled();
  });
});

describe('la file et les laborantins', () => {
  it('« mes demandes » et « a confier »', async () => {
    prisma.demandeAnalyse.findMany.mockResolvedValue([]);
    prisma.demandeAnalyse.count.mockResolvedValue(0);
    await fileDesDemandes(awa, { confiee: 'MOI', page: 1, limit: 20 });
    expect(prisma.demandeAnalyse.findMany.mock.calls[0][0].where).toMatchObject({ idLaborantin: 'tech-awa' });
    await fileDesDemandes(accueil, { confiee: 'PERSONNE', statut: 'RECUE', page: 1, limit: 20 });
    expect(prisma.demandeAnalyse.findMany.mock.calls[1][0].where).toMatchObject({ idLaborantin: null, statut: 'RECUE', NOT: { statut: { in: ['VALIDEE', 'ANNULEE'] } } });
  });

  it('chaque laborantin avec ce qu il a en cours', async () => {
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'tech-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null }, { id: 'tech-moussa', prenom: 'Moussa', nom: 'Bah', photoUrl: null }]);
    prisma.demandeAnalyse.groupBy.mockResolvedValue([{ idLaborantin: 'tech-awa', _count: { _all: 3 } }]);
    expect(await laborantins(accueil)).toEqual([
      { id: 'tech-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, enCours: 3 },
      { id: 'tech-moussa', prenom: 'Moussa', nom: 'Bah', photoUrl: null, enCours: 0 },
    ]);
  });
});

describe('le patient', () => {
  it('ne voit pas qui s occupe de ses analyses, meme une fois les resultats diffuses', () => {
    const avec = demande({ idLaborantin: 'tech-awa', laborantin: personne('tech-awa', 'Awa'), confieeLe: new Date(), diffuseePatientLe: new Date(),
      attributions: [{ creeLe: new Date(), motif: 'x', laborantin: personne('tech-awa', 'Awa'), precedent: null, auteur: personne('acc-1', 'Fatou', 'AGENT_ACCUEIL') }] });
    const vue = versDemandeViewPatient(avec as never);
    expect(vue.laborantin).toBeNull();
    expect(vue.confieeLe).toBeNull();
    expect(vue.attributions).toEqual([]);
  });
});
