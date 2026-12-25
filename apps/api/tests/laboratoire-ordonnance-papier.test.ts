// A1 (suite, 2026-12-25) : l'ordonnance papier au laboratoire autonome.
// Saisie, validation (resultats visibles tout de suite, alerte critique au
// directeur), renvoi refuse, annulation, vue du patient, compte rendu.
// Prisma est simule.
import { creerOrdonnancePapier, annulerOrdonnancePapier, joindrePhotoOrdonnance } from '../src/services/ordonnance-papier.service';
import { confirmerAppelPatient, redirigerDemande, rendreCompteRendu, validerResultats } from '../src/services/laboratoire.service';
import { creerPatientAuComptoir, versDemandeView, versDemandeViewPatient } from '../src/services/hopital.service';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
    patientProfile: { findUnique: jest.fn(), create: jest.fn() },
    examen: { findMany: jest.fn() },
    plateauTechnique: { findMany: jest.fn() },
    episodeSoins: { create: jest.fn() },
    structureSante: { findUnique: jest.fn(), findFirst: jest.fn() },
    demandeAnalyse: { create: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    ligneDemandeAnalyse: { createMany: jest.fn() },
    alerteResultatCritique: { create: jest.fn(), updateMany: jest.fn() },
    redirectionDemandeAnalyse: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/services/parametres.service', () => ({
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'KÈNÈYA', nomCourt: 'KENEYA', copyright: '©', logoUrl: '', telephone: '', emailContact: '' }),
}));
jest.mock('../src/services/courriel.service', () => ({ envoyerCourriel: jest.fn() }));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async (p: string) => `${p}-2026-000009`) }));
jest.mock('../src/services/facture-visite.service', () => ({
  facturerAuLaboratoire: jest.fn(), fermerVisitesDuLaboratoire: jest.fn(), resteDuAuLaboratoire: jest.fn(), retirerDuLaboratoire: jest.fn(),
  facturerExamensInternes: jest.fn(), annulerLignesDeDemande: jest.fn(),
}));
jest.mock('../src/services/document-emetteur.service', () => ({
  identiteDocument: jest.fn().mockResolvedValue({ nom: 'Labo Kindia', logoUrl: '', ligneEntete: '', copyright: '©', telephone: '', emailContact: '' }),
}));
jest.mock('../src/services/privacy.service', () => ({ initialiserConsentementsParDefaut: jest.fn() }));
jest.mock('../src/services/fichier-message.service', () => ({
  ...jest.requireActual('../src/services/fichier-message.service'),
  fichiersActives: () => true,
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const factures = jest.requireMock('../src/services/facture-visite.service') as Record<string, M>;
const { envoyerCourriel } = jest.requireMock('../src/services/courriel.service') as { envoyerCourriel: M };

const laborantin: JwtPayload = { userId: 'tech-1', role: 'TECHNICIEN_LABO', sessionId: 's' } as JwtPayload;
const directeur: JwtPayload = { userId: 'dir-1', role: 'ADMIN_STRUCTURE', sessionId: 's' } as JwtPayload;

const hemoglobine = { id: 'ex-hb', codeLoinc: '718-7', libelle: 'Hemoglobine', categorie: 'HEMATOLOGIE', specimen: 'SANG', unite: 'g/dL', aJeun: false, consignes: null, prixGnf: null, refMin: 12, refMax: 17, refTexte: null, critiqueMin: 7, critiqueMax: 20 };
const personne = (id: string, role: string) => ({ id, prenom: 'P', nom: id, role });
const resultat = (interpretation: string) => ({ id: 'res-1', valeur: '6', valeurNumerique: 6, unite: 'g/dL', refMin: 12, refMax: 17, refTexte: null, interpretation, commentaire: null, saisiLe: new Date(), saisiPar: personne('tech-1', 'TECHNICIEN_LABO'), echantillon: null });

/** Une ordonnance papier saisie au laboratoire autonome. */
function papier(statut: string, extra: Record<string, unknown> = {}) {
  return {
    id: 'da-9', numero: 'DA-2026-000009', urgence: 'ROUTINE', statut, indicationClinique: null, consignesPatient: null,
    creeLe: new Date('2026-12-25T09:00:00Z'), transmiseLe: new Date(), annuleeLe: null, motifAnnulation: null,
    lieuPrelevement: null, creneauPrelevement: null, recueLe: new Date(), preleveeLe: null, valideeLe: null, commentaireLaboratoire: null,
    commentaireMedecin: null, diffuseePatientLe: null, liberePar: null,
    idEpisode: 'ep-9', idPatient: 'pat-1', idPrescripteur: null, idLaboratoire: 'labo-A', idValideur: null, idLaborantin: 'tech-1',
    origine: 'ORDONNANCE_PAPIER', medecinExterne: 'Dr Mamadou Bah', lieuExerciceExterne: 'Cabinet du marche', dateOrdonnance: new Date('2026-12-20T00:00:00Z'),
    photoOrdonnance: null, photoOrdonnanceType: null, saisiPar: personne('tech-1', 'TECHNICIEN_LABO'),
    episode: { numero: 'EP-2026-000009', idStructure: 'labo-A' },
    patient: { id: 'pat-1', utilisateur: { prenom: 'Awa', nom: 'Diallo', telephone: '+224620000001' } },
    prescripteur: null, laboratoire: { id: 'labo-A', nom: 'Labo Kindia', type: 'LABORATOIRE', prefecture: 'Kindia' },
    valideur: null, echantillons: [], redirections: [], laborantin: personne('tech-1', 'TECHNICIEN_LABO'), attributions: [],
    lignes: [{ id: 'li-hb', commentaire: null, idDemande: 'da-9', idExamen: 'ex-hb', examen: hemoglobine, resultat: null }],
    _count: { alertesCritiques: 0 },
    ...extra,
  };
}

const saisie = { idPatient: 'pat-1', medecin: '  Dr Mamadou   Bah ', lieuExercice: 'Cabinet du marche', dateOrdonnance: '2026-12-20', examens: ['ex-hb'] };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  prisma.utilisateur!.findUnique!.mockResolvedValue({
    id: 'tech-1', idStructure: 'labo-A', prenom: 'Fode', nom: 'Camara', email: null, langue: 'fr',
    structure: { id: 'labo-A', nom: 'Labo Kindia', type: 'LABORATOIRE' },
  });
  prisma.utilisateur!.findFirst!.mockResolvedValue({ id: 'user-pat', prenom: 'Awa', nom: 'Diallo', email: null, langue: 'fr' });
  prisma.patientProfile!.findUnique!.mockResolvedValue({ id: 'pat-1' });
  prisma.examen!.findMany!.mockResolvedValue([{ id: 'ex-hb', aJeun: false, consignes: null, specimen: 'SANG' }]);
  prisma.plateauTechnique!.findMany!.mockResolvedValue([]);
  prisma.episodeSoins!.create!.mockResolvedValue({ id: 'ep-9' });
  prisma.demandeAnalyse!.create!.mockResolvedValue({ id: 'da-9' });
  prisma.demandeAnalyse!.findUniqueOrThrow!.mockResolvedValue(papier('RECUE'));
  prisma.demandeAnalyse!.updateMany!.mockResolvedValue({ count: 1 });
  prisma.demandeAnalyse!.update!.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => papier((data['statut'] as string) ?? 'RECUE', data));
  prisma.alerteResultatCritique!.updateMany!.mockResolvedValue({ count: 1 });
});

describe('saisir une ordonnance papier', () => {
  it('cree une demande recue, sans medecin de la plateforme, et ouvre la facture du laboratoire', async () => {
    const vue = await creerOrdonnancePapier(laborantin, saisie);

    const data = prisma.demandeAnalyse!.create!.mock.calls[0][0].data;
    expect(data).toMatchObject({
      statut: 'RECUE', origine: 'ORDONNANCE_PAPIER', medecinExterne: 'Dr Mamadou Bah', lieuExerciceExterne: 'Cabinet du marche',
      idSaisiPar: 'tech-1', idLaboratoire: 'labo-A', idPatient: 'pat-1', idEpisode: 'ep-9',
    });
    expect(data.idPrescripteur).toBeUndefined();
    expect(prisma.episodeSoins!.create!.mock.calls[0][0].data).toMatchObject({ idStructure: 'labo-A', statut: 'EN_COURS' });
    expect(factures['facturerExamensInternes']).toHaveBeenCalledWith(prisma, { id: 'ep-9', idStructure: 'labo-A', idPatient: 'pat-1' }, expect.objectContaining({ id: 'da-9' }), 'tech-1');
    // L'ecran affiche le medecin externe a la place du prescripteur.
    expect(vue.prescripteur).toMatchObject({ id: '', nom: 'Dr Mamadou Bah' });
    expect(vue.ordonnancePapier).toMatchObject({ medecin: 'Dr Mamadou Bah', telephonePatient: '+224620000001' });
  });

  it('seulement au laboratoire autonome', async () => {
    prisma.utilisateur!.findUnique!.mockResolvedValue({ id: 'tech-1', structure: { id: 'hop-1', nom: 'Hopital', type: 'HOPITAL_REG' } });
    await expect(creerOrdonnancePapier(laborantin, saisie)).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.demandeAnalyse!.create).not.toHaveBeenCalled();
  });

  it('refuse un examen que le laboratoire ne realise pas', async () => {
    prisma.plateauTechnique!.findMany!.mockResolvedValue([{ idExamen: 'ex-autre', actif: true }]);
    await expect(creerOrdonnancePapier(laborantin, saisie)).rejects.toThrow(/pas realise/);
  });

  it('refuse une ordonnance datee du futur', async () => {
    await expect(creerOrdonnancePapier(laborantin, { ...saisie, dateOrdonnance: '2999-01-01' })).rejects.toBeInstanceOf(ValidationError);
    await expect(creerOrdonnancePapier(laborantin, { ...saisie, dateOrdonnance: '2026-02-31' })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('valider une ordonnance papier', () => {
  it('sans critique : le patient voit ses resultats tout de suite', async () => {
    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('EN_ANALYSE', { lignes: [{ id: 'li-hb', examen: hemoglobine, resultat: resultat('ANORMAL') }] }));
    await validerResultats(laborantin, 'da-9', {});

    const data = prisma.demandeAnalyse!.update!.mock.calls[0][0].data;
    expect(data).toMatchObject({ statut: 'VALIDEE', idValideur: 'tech-1' });
    expect(data.diffuseePatientLe).toBeInstanceOf(Date);
    expect(prisma.alerteResultatCritique!.create).not.toHaveBeenCalled();
    expect(notifierSansBloquer).toHaveBeenCalledTimes(1);
    expect(notifierSansBloquer.mock.calls[0][0]).toMatchObject({ idUtilisateur: 'user-pat', type: 'RESULTATS_DISPONIBLES' });
  });

  it('avec critique : alerte au directeur, avec le numero du patient', async () => {
    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('EN_ANALYSE', { lignes: [{ id: 'li-hb', examen: hemoglobine, resultat: resultat('CRITIQUE') }] }));
    prisma.utilisateur!.findFirst!.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => (
      where['role'] === 'ADMIN_STRUCTURE'
        ? { id: 'dir-1', prenom: 'Sona', nom: 'Kaba', email: null, langue: 'fr' }
        : { id: 'user-pat', prenom: 'Awa', nom: 'Diallo', email: null, langue: 'fr' }
    ));
    await validerResultats(laborantin, 'da-9', {});

    expect(prisma.alerteResultatCritique!.create).toHaveBeenCalledWith({ data: { idDemande: 'da-9', idResultat: 'res-1', idDestinataire: 'dir-1' } });
    const alerte = notifierSansBloquer.mock.calls.find((c) => c[0].type === 'RESULTAT_CRITIQUE')![0];
    expect(alerte).toMatchObject({ idUtilisateur: 'dir-1', lienAction: '/laboratoire/demandes/da-9' });
    expect(alerte.contenu).toContain('+224620000001');
    expect(alerte.contenu).toMatch(/Appelez le patient/);
    // Le patient voit quand meme ses resultats.
    expect(prisma.demandeAnalyse!.update!.mock.calls[0][0].data.diffuseePatientLe).toBeInstanceOf(Date);
  });

  it('sans directeur actif, l alerte va au laborantin qui valide', async () => {
    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('EN_ANALYSE', { lignes: [{ id: 'li-hb', examen: hemoglobine, resultat: resultat('CRITIQUE') }] }));
    prisma.utilisateur!.findFirst!.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => (
      where['role'] === 'ADMIN_STRUCTURE' ? null : { id: 'user-pat', prenom: 'Awa', nom: 'Diallo', email: null, langue: 'fr' }
    ));
    await validerResultats(laborantin, 'da-9', {});
    expect(prisma.alerteResultatCritique!.create).toHaveBeenCalledWith({ data: { idDemande: 'da-9', idResultat: 'res-1', idDestinataire: 'tech-1' } });
  });

  it('le directeur confirme l appel : ses alertes sont levees', async () => {
    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('VALIDEE'));
    await confirmerAppelPatient(directeur, 'da-9');
    expect(prisma.alerteResultatCritique!.updateMany!.mock.calls[0][0].where).toMatchObject({ idDemande: 'da-9', accuseeLe: null });
  });

  it('sans alerte qui lui soit adressee, rien a confirmer', async () => {
    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('VALIDEE'));
    prisma.alerteResultatCritique!.updateMany!.mockResolvedValue({ count: 0 });
    await expect(confirmerAppelPatient(directeur, 'da-9')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('ce qu on ne fait pas avec une ordonnance papier', () => {
  it('elle ne se renvoie pas vers un autre laboratoire', async () => {
    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('RECUE'));
    await expect(redirigerDemande(laborantin, 'da-9', { idLaboratoire: 'labo-B', motif: 'Automate en panne' })).rejects.toThrow(/ne se renvoie pas/);
  });

  it('elle s annule avant le prelevement, pas apres', async () => {
    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('RECUE'));
    prisma.demandeAnalyse!.findUniqueOrThrow!.mockResolvedValue(papier('ANNULEE'));
    await annulerOrdonnancePapier(laborantin, 'da-9', 'Erreur de saisie du patient');
    expect(factures['annulerLignesDeDemande']).toHaveBeenCalledWith(prisma, 'da-9', 'Erreur de saisie du patient', 'tech-1');

    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('PRELEVEE'));
    await expect(annulerOrdonnancePapier(laborantin, 'da-9', 'Trop tard')).rejects.toBeInstanceOf(ConflictError);
  });

  it('la photo doit etre une image ou un PDF', async () => {
    prisma.demandeAnalyse!.findFirst!.mockResolvedValue(papier('RECUE'));
    await expect(joindrePhotoOrdonnance(laborantin, 'da-9', { buffer: Buffer.from('<html>'), originalname: 'o.html', mimetype: 'image/png' }))
      .rejects.toThrow(/photo \(JPEG, PNG, WebP\) ou un PDF/);
  });
});

describe('ce que voient le patient et le papier', () => {
  it('le patient voit le medecin et la date, pas la photo ni son numero ni qui a saisi', () => {
    const vue = versDemandeViewPatient(papier('VALIDEE', { diffuseePatientLe: new Date(), photoOrdonnance: 'abc' }) as never);
    expect(vue.ordonnancePapier).toMatchObject({ medecin: 'Dr Mamadou Bah', aPhoto: false, saisiePar: null, telephonePatient: null });
  });

  it('une demande de la plateforme n a pas d ordonnance papier', () => {
    const vue = versDemandeView(papier('RECUE', { origine: 'PLATEFORME', idPrescripteur: 'med-1', prescripteur: personne('med-1', 'MEDECIN') }) as never);
    expect(vue.ordonnancePapier).toBeNull();
    expect(vue.prescripteur.id).toBe('med-1');
  });

  it('le compte rendu nomme le medecin, son lieu et la date de l ordonnance', async () => {
    prisma.patientProfile!.findUnique!.mockResolvedValue({ sexe: 'F', dateNaissance: new Date('1990-01-01'), qrCode: 'QR1' });
    const html = await rendreCompteRendu(versDemandeView(papier('VALIDEE') as never));
    expect(html).toContain('Prescrit par Dr Mamadou Bah, Cabinet du marche (ordonnance papier du 20/12/2026)');
  });
});

describe('le patient cree au comptoir du laboratoire', () => {
  const dossier = { telephone: '+224620000002', prenom: 'Kadiatou', nom: 'Sow', dateNaissance: '1995-04-02', sexe: 'F', prefecture: 'Kindia' };

  beforeEach(() => {
    prisma.utilisateur!.findUnique!.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => (
      where['telephone'] ? null : { idStructure: 'labo-A', medecinProfile: null }
    ));
    prisma.utilisateur!.create!.mockResolvedValue({ id: 'u-new', prenom: 'Kadiatou', nom: 'Sow' });
    prisma.patientProfile!.create!.mockResolvedValue({ id: 'pat-new' });
    prisma.structureSante!.findUnique!.mockResolvedValue({ nom: 'Labo Kindia' });
    envoyerCourriel.mockResolvedValue(undefined);
  });

  it('avec une adresse, les acces partent par e-mail ; le laboratoire ne devient pas sa structure de suivi', async () => {
    const r = await creerPatientAuComptoir(laborantin, { ...dossier, email: 'kadi@exemple.gn' }, { rattacher: false });
    expect(r.emailEnvoye).toBe(true);
    expect(prisma.patientProfile!.create!.mock.calls[0][0].data.idStructurePreferee).toBeNull();
    const courriel = envoyerCourriel.mock.calls[0][0] as { destinataire: string; html: string };
    expect(courriel.destinataire).toBe('kadi@exemple.gn');
    expect(courriel.html).toContain(r.motDePasseTemporaire);
    expect(courriel.html).toContain('Labo Kindia');
  });

  it('sans adresse, rien ne part : le mot de passe est a remettre', async () => {
    const r = await creerPatientAuComptoir(laborantin, dossier, { rattacher: false });
    expect(r.emailEnvoye).toBe(false);
    expect(envoyerCourriel).not.toHaveBeenCalled();
  });

  it('un courriel en echec ne fait pas croire qu il est parti', async () => {
    envoyerCourriel.mockRejectedValue(new Error('SMTP indisponible'));
    const r = await creerPatientAuComptoir(laborantin, { ...dossier, email: 'kadi@exemple.gn' }, { rattacher: false });
    expect(r.emailEnvoye).toBe(false);
  });
});
