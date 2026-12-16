// Un laboratoire renvoie une demande recue vers un autre (2026-11-28).
//
// Ce que ce fichier tient :
//   - avant le prelevement seulement (TRANSMISE ou RECUE) ;
//   - vers un laboratoire actif de la plateforme, jamais vers soi-meme ;
//   - la demande arrive neuve chez l'autre : TRANSMISE, sans creneau ;
//   - le statut est reverifie dans l'ecriture (un prelevement concurrent gagne) ;
//   - le chemin est garde, le prescripteur et le patient sont prevenus, le
//     courriel ne dit pas qu'il s'agit d'analyses (jamais de SMS) ;
//   - la liste proposee ne contient jamais le laboratoire lui-meme ;
//   - le patient voit le chemin, sans le motif ni l'auteur.
import { laboratoiresPourRedirection, redirigerDemande } from '../src/services/laboratoire.service';
import { versDemandeView, versDemandeViewPatient } from '../src/services/hopital.service';
import { redirigerDemandeSchema } from '../src/validators/api.schemas';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/services/arrivee-labo.service', () => ({
  notifierArriveeDemande: jest.fn().mockResolvedValue(undefined),
  mentionUrgence: jest.fn().mockReturnValue(''),
}));
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn() },
    demandeAnalyse: { findFirst: jest.fn(), findUniqueOrThrow: jest.fn(), updateMany: jest.fn() },
    structureSante: { findFirst: jest.fn() },
    redirectionDemandeAnalyse: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
// A1a : la facture du laboratoire autonome a ses propres tests (facture-visite).
jest.mock('../src/services/facture-visite.service', () => ({ retirerDuLaboratoire: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/notification.service', () => ({
  notifierSansBloquer: jest.fn().mockResolvedValue(undefined),
  envoyerSmsSimule: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'KÈNÈYA', nomCourt: 'KENEYA', copyright: '©', logoUrl: '', telephone: '', emailContact: '' }),
}));
jest.mock('../src/services/courriel.service', () => ({ envoyerCourriel: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/access-control.service', () => ({ buildPatientWhereForUser: jest.fn().mockResolvedValue({}) }));
jest.mock('../src/services/plateau-technique.service', () => ({
  ...jest.requireActual('../src/services/plateau-technique.service'),
  laboratoiresPour: jest.fn(),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M };
    demandeAnalyse: { findFirst: M; findUniqueOrThrow: M; updateMany: M };
    structureSante: { findFirst: M };
    redirectionDemandeAnalyse: { create: M };
    $transaction: M;
  };
};
const { notifierSansBloquer, envoyerSmsSimule } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M; envoyerSmsSimule: M };
const { envoyerCourriel } = jest.requireMock('../src/services/courriel.service') as { envoyerCourriel: M };
const { laboratoiresPour } = jest.requireMock('../src/services/plateau-technique.service') as { laboratoiresPour: M };

const laborantin = { userId: 'tech-1', role: 'TECHNICIEN_LABO', sessionId: 's' } as JwtPayload;
const hemoglobine = { id: 'ex-hb', codeLoinc: '718-7', libelle: 'Hemoglobine', categorie: 'HEMATOLOGIE', specimen: 'SANG' };

function demande(statut: string, extra: Record<string, unknown> = {}) {
  return {
    id: 'da-1', numero: 'DA-2026-000001', urgence: 'ROUTINE', statut, indicationClinique: null, consignesPatient: null,
    creeLe: new Date(), transmiseLe: new Date(), annuleeLe: null, motifAnnulation: null,
    lieuPrelevement: 'SUR_PLACE', creneauPrelevement: new Date(), recueLe: new Date(), preleveeLe: null, valideeLe: null,
    commentaireLaboratoire: null, commentaireMedecin: null, diffuseePatientLe: null,
    idEpisode: 'ep-1', idPatient: 'pat-1', idPrescripteur: 'med-1', idLaboratoire: 'labo-A', idValideur: null,
    episode: { numero: 'EP-2026-000001' },
    patient: { id: 'pat-1', utilisateur: { prenom: 'Awa', nom: 'Diallo' } },
    prescripteur: { id: 'med-1', prenom: 'F', nom: 'Camara', role: 'MEDECIN' },
    laboratoire: { id: 'labo-A', nom: 'Labo Kindia', type: 'LABORATOIRE', prefecture: 'Kindia' },
    valideur: null, liberePar: null, echantillons: [],
    lignes: [{ id: 'li-hb', commentaire: null, examen: hemoglobine, resultat: null }],
    _count: { alertesCritiques: 0 },
    redirections: [],
    ...extra,
  };
}

const CIBLE = { id: 'labo-B', nom: 'Labo Conakry', adresse: 'Kaloum', prefecture: 'Conakry', telephone: '620000099' };
const DTO = { idLaboratoire: 'labo-B', motif: '  Automate   en panne  ' };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ id: 'tech-1', idStructure: 'labo-A' });
  prisma.utilisateur.findFirst.mockResolvedValue({ id: 'user-pat', prenom: 'Awa', nom: 'Diallo', email: 'awa@exemple.gn', langue: 'fr' });
  prisma.demandeAnalyse.findFirst.mockResolvedValue(demande('RECUE'));
  prisma.structureSante.findFirst.mockResolvedValue(CIBLE);
  prisma.demandeAnalyse.updateMany.mockResolvedValue({ count: 1 });
  prisma.demandeAnalyse.findUniqueOrThrow.mockResolvedValue(demande('TRANSMISE', {
    idLaboratoire: 'labo-B', laboratoire: { id: 'labo-B', nom: 'Labo Conakry', type: 'LABORATOIRE', prefecture: 'Conakry' },
  }));
});

describe('rediriger une demande : les regles', () => {
  it('seulement une demande de son laboratoire', async () => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue(null);
    await expect(redirigerDemande(laborantin, 'da-1', DTO)).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.demandeAnalyse.findFirst.mock.calls[0][0].where).toEqual({ id: 'da-1', idLaboratoire: 'labo-A' });
  });

  it.each(['PRELEVEE', 'EN_ANALYSE', 'VALIDEE', 'ANNULEE'])('jamais apres le prelevement (%s)', async (statut) => {
    prisma.demandeAnalyse.findFirst.mockResolvedValue(demande(statut));
    await expect(redirigerDemande(laborantin, 'da-1', DTO)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.demandeAnalyse.updateMany).not.toHaveBeenCalled();
  });

  it('jamais vers soi-meme', async () => {
    await expect(redirigerDemande(laborantin, 'da-1', { ...DTO, idLaboratoire: 'labo-A' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('seulement vers un laboratoire actif de la plateforme', async () => {
    prisma.structureSante.findFirst.mockResolvedValue(null);
    await expect(redirigerDemande(laborantin, 'da-1', DTO)).rejects.toBeInstanceOf(ValidationError);
    const ou = prisma.structureSante.findFirst.mock.calls[0][0].where;
    expect(ou.id).toBe('labo-B');
    expect(ou.estActive).toBe(true);
    expect(ou.type.in).toEqual(expect.arrayContaining(['LABORATOIRE', 'CHU']));
    expect(ou.type.in).not.toContain('PHARMACIE');
  });

  it('un prelevement enregistre entre-temps gagne : rien ne part', async () => {
    prisma.demandeAnalyse.updateMany.mockResolvedValue({ count: 0 });
    await expect(redirigerDemande(laborantin, 'da-1', DTO)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.redirectionDemandeAnalyse.create).not.toHaveBeenCalled();
    expect(notifierSansBloquer).not.toHaveBeenCalled();
  });

  it('le motif est exige, et lisible', () => {
    expect(redirigerDemandeSchema.safeParse({ idLaboratoire: 'labo-B', motif: 'non' }).success).toBe(false);
    expect(redirigerDemandeSchema.safeParse({ idLaboratoire: 'labo-B' }).success).toBe(false);
    expect(redirigerDemandeSchema.parse({ idLaboratoire: 'labo-B', motif: ' Reactif epuise ' }).motif).toBe('Reactif epuise');
  });
});

describe('rediriger une demande : ce qui se passe', () => {
  it('la demande arrive neuve chez l autre laboratoire', async () => {
    await redirigerDemande(laborantin, 'da-1', DTO);
    const appel = prisma.demandeAnalyse.updateMany.mock.calls[0][0];
    expect(appel.where).toEqual({ id: 'da-1', idLaboratoire: 'labo-A', statut: { in: ['TRANSMISE', 'RECUE'] } });
    // Lot O1 : elle quitte aussi son laborantin ; l'autre laboratoire la confiera.
    expect(appel.data).toEqual({ idLaboratoire: 'labo-B', statut: 'TRANSMISE', recueLe: null, lieuPrelevement: null, creneauPrelevement: null, idLaborantin: null, confieeLe: null });
    const { notifierArriveeDemande } = jest.requireMock('../src/services/arrivee-labo.service') as { notifierArriveeDemande: jest.Mock };
    expect(notifierArriveeDemande).toHaveBeenCalledWith('labo-B', expect.objectContaining({ id: 'da-1' }), expect.any(String));
  });

  it('le chemin est garde : de, vers, qui, pourquoi', async () => {
    await redirigerDemande(laborantin, 'da-1', DTO);
    expect(prisma.redirectionDemandeAnalyse.create.mock.calls[0][0].data).toEqual({
      idDemande: 'da-1', idLaboratoireDepart: 'labo-A', idLaboratoireArrivee: 'labo-B', idAuteur: 'tech-1', motif: 'Automate en panne',
    });
  });

  it('le prescripteur sait ou et pourquoi ; le patient sait ou aller', async () => {
    await redirigerDemande(laborantin, 'da-1', DTO);
    const [prescripteur, patient] = notifierSansBloquer.mock.calls.map((c) => c[0]);
    expect(prescripteur.idUtilisateur).toBe('med-1');
    expect(prescripteur.contenu).toContain('Labo Kindia');
    expect(prescripteur.contenu).toContain('Labo Conakry');
    expect(prescripteur.contenu).toContain('Automate en panne');
    expect(patient.idUtilisateur).toBe('user-pat');
    expect(patient.contenu).toContain('Labo Conakry, Kaloum, Conakry');
    // Le motif est une affaire entre professionnels.
    expect(patient.contenu).not.toContain('Automate');
  });

  it('le courriel ne dit pas qu il s agit d analyses, et aucun SMS ne part', async () => {
    await redirigerDemande(laborantin, 'da-1', DTO);
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
    expect(envoyerCourriel).toHaveBeenCalledTimes(1);
    const { destinataire, sujet, html } = envoyerCourriel.mock.calls[0][0] as { destinataire: string; sujet: string; html: string };
    expect(destinataire).toBe('awa@exemple.gn');
    expect(`${sujet} ${html}`.toLowerCase()).not.toMatch(/analyse|laboratoire|labo|conakry|kaloum/);
  });

  it('sans e-mail, la notification invite le patient a en ajouter une', async () => {
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'user-pat', prenom: 'Awa', nom: 'Diallo', email: null, langue: 'fr' });
    await redirigerDemande(laborantin, 'da-1', DTO);
    expect(envoyerCourriel).not.toHaveBeenCalled();
    const patient = notifierSansBloquer.mock.calls.map((c) => c[0]).find((n) => n.idUtilisateur === 'user-pat');
    expect(patient.contenu).toMatch(/adresse e-mail/);
  });
});

describe('les laboratoires proposes', () => {
  it('ceux du plateau pour les examens de la demande, sans le laboratoire lui-meme', async () => {
    const l = (id: string) => ({ id, nom: id, type: 'LABORATOIRE', prefecture: 'Kindia', origine: 'AUTRE', couverts: 1, demandes: 1, nonCouverts: [] });
    laboratoiresPour.mockResolvedValue({ interne: [l('labo-A')], conseilles: [], autres: [l('labo-B'), l('labo-A')], prefecture: 'Kindia', toutLePays: false });
    const choix = await laboratoiresPourRedirection(laborantin, 'da-1', true);
    expect(laboratoiresPour).toHaveBeenCalledWith(laborantin, ['ex-hb'], true);
    expect(choix.interne).toEqual([]);
    expect(choix.autres.map((x) => x.id)).toEqual(['labo-B']);
  });
});

describe('la fiche garde le chemin', () => {
  const avecChemin = demande('TRANSMISE', {
    redirections: [{
      creeLe: new Date('2026-11-28T10:00:00Z'), motif: 'Automate en panne',
      laboratoireDepart: { id: 'labo-A', nom: 'Labo Kindia' }, laboratoireArrivee: { id: 'labo-B', nom: 'Labo Conakry' },
      auteur: { id: 'tech-1', prenom: 'M', nom: 'Bah', role: 'TECHNICIEN_LABO' },
    }],
  });

  it('les professionnels voient de, vers, quand, qui, pourquoi', () => {
    const vue = versDemandeView(avecChemin as never);
    expect(vue.redirections).toEqual([{
      le: new Date('2026-11-28T10:00:00Z'), depuis: { id: 'labo-A', nom: 'Labo Kindia' }, vers: { id: 'labo-B', nom: 'Labo Conakry' },
      motif: 'Automate en panne', par: { id: 'tech-1', prenom: 'M', nom: 'Bah', role: 'TECHNICIEN_LABO' },
    }]);
  });

  it('le patient voit le chemin, sans le motif ni l auteur', () => {
    const vue = versDemandeViewPatient(avecChemin as never);
    expect(vue.redirections?.[0]).toEqual(expect.objectContaining({ motif: null, par: null }));
    expect(vue.redirections?.[0].vers.nom).toBe('Labo Conakry');
  });

  it('meme une fois les resultats diffuses, ni le motif ni l auteur', () => {
    const vue = versDemandeViewPatient({ ...avecChemin, diffuseePatientLe: new Date() } as never);
    expect(vue.redirections?.[0]).toEqual(expect.objectContaining({ motif: null, par: null }));
    expect(vue.redirections?.[0].vers.nom).toBe('Labo Conakry');
  });
});
