// Lot T5 (2026-12-12) : l'ordonnance a distance.
//
// Ce que ce fichier tient :
//   - sur une fiche en ligne, seul le medecin de la seance prescrit, pendant
//     la seance, jusqu'a « Terminer » ; apres, il faut une nouvelle consultation ;
//   - un produit reglemente est refuse a distance d'office, un produit de la
//     liste nationale aussi, avec le message « a prescrire au cabinet » ;
//   - au cabinet, rien ne change ;
//   - la liste et la case « reglemente » : l'administration nationale seule,
//     toujours avec un motif, au journal avec la source, sans nom de produit ;
//   - l'import et l'acceptation d'une demande de produit cochent, jamais ne
//     decochent ;
//   - « Terminer » signe la fiche et ses ordonnances ; le patient est prevenu
//     (« une ordonnance est disponible », rien d'autre) ; le journal garde le
//     numero, le medecin et le nombre de lignes.
import { MESSAGE_INTERDIT_A_DISTANCE } from '@baobaoheath/shared-types';
import { addOrdonnance, alertesPrescription } from '../src/services/consultation.service';
import {
  ajouterInterdit, definirReglemente, listerInterdits, raisonInterditADistance, retirerInterdit,
} from '../src/services/prescription-distance.service';
import { importerReferentiel } from '../src/services/referentiel.service';
import { accepter as accepterDemandeProduit } from '../src/services/demande-produit.service';
import { terminerSeance } from '../src/services/seance-video.service';
import { validerConsultation } from '../src/services/medecin.service';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    consultation: { findUnique: jest.fn(), update: jest.fn() },
    medicament: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
    medicamentInterditADistance: { findUnique: jest.fn(), create: jest.fn(), deleteMany: jest.fn() },
    ligneOrdonnance: { create: jest.fn() },
    ordonnance: { findMany: jest.fn(), updateMany: jest.fn() },
    rendezVous: { findUnique: jest.fn(), updateMany: jest.fn() },
    utilisateur: { findMany: jest.fn() },
    demandeProduit: { findUnique: jest.fn(), updateMany: jest.fn(), findUniqueOrThrow: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn();
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/utils/cache', () => ({ ...jest.requireActual('../src/utils/cache'), cacheDel: jest.fn() }));
jest.mock('../src/services/prescription-securite.service', () => ({
  ...jest.requireActual('../src/services/prescription-securite.service'),
  analyserPrescription: jest.fn(),
}));
jest.mock('../src/services/ordonnance.service', () => ({
  ...jest.requireActual('../src/services/ordonnance.service'),
  ordonnanceEnRedaction: jest.fn(),
  appliquerReglesDocument: jest.fn(),
}));
jest.mock('../src/services/access-control.service', () => ({
  ...jest.requireActual('../src/services/access-control.service'),
  assertCanAccessPatient: jest.fn(),
  assertCanAccessConsultation: jest.fn(),
  buildConsultationWhereForUser: jest.fn(),
}));
jest.mock('../src/services/sync.service', () => ({ recordSyncEvent: jest.fn() }));
jest.mock('../src/realtime/rendez-vous.events', () => ({ diffuserRendezVous: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(), envoyerSmsSimule: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerCourrielTeleconsultation: jest.fn(), envoyerCourrielOrdonnanceDisponible: jest.fn() }));
jest.mock('../src/services/commande.service', () => ({ lancerRecherchePharmacie: jest.fn() }));
jest.mock('../src/services/appels.service', () => ({ lancerSeance: jest.fn(), terminerAppelsDeLaSeance: jest.fn() }));
jest.mock('../src/services/parametres.service', () => {
  const vrai = jest.requireActual('../src/services/parametres.service');
  return { ...vrai, getValeursParametres: jest.fn(), getIdentitePlateforme: jest.fn() };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    consultation: { findUnique: M; update: M };
    medicament: { findUnique: M; findFirst: M; findMany: M; findUniqueOrThrow: M; update: M; updateMany: M; create: M };
    medicamentInterditADistance: { findUnique: M; create: M; deleteMany: M };
    ligneOrdonnance: { create: M };
    ordonnance: { findMany: M; updateMany: M };
    rendezVous: { findUnique: M; updateMany: M };
    utilisateur: { findMany: M };
    demandeProduit: { findUnique: M; updateMany: M; findUniqueOrThrow: M };
    journalAudit: { create: M };
    $transaction: M;
  };
};
const { analyserPrescription } = jest.requireMock('../src/services/prescription-securite.service') as { analyserPrescription: M };
const { ordonnanceEnRedaction } = jest.requireMock('../src/services/ordonnance.service') as { ordonnanceEnRedaction: M };
const { getValeursParametres } = jest.requireMock('../src/services/parametres.service') as { getValeursParametres: M };
const { notifierSansBloquer } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M };
const { envoyerCourrielOrdonnanceDisponible } = jest.requireMock('../src/services/email.service') as { envoyerCourrielOrdonnanceDisponible: M };
const { lancerRecherchePharmacie } = jest.requireMock('../src/services/commande.service') as { lancerRecherchePharmacie: M };
const { cacheDel } = jest.requireMock('../src/utils/cache') as { cacheDel: M };
const { terminerAppelsDeLaSeance } = jest.requireMock('../src/services/appels.service') as { terminerAppelsDeLaSeance: M };

const medecin: JwtPayload = { userId: 'med-1', role: 'MEDECIN' } as JwtPayload;
const autreMedecin: JwtPayload = { userId: 'med-2', role: 'MEDECIN' } as JwtPayload;
const adminNational: JwtPayload = { userId: 'adm-n', role: 'ADMIN_NATIONAL' } as JwtPayload;
const superAdmin: JwtPayload = { userId: 'sup', role: 'SUPER_ADMIN' } as JwtPayload;
const adminRegional: JwtPayload = { userId: 'adm-r', role: 'ADMIN_REGIONAL' } as JwtPayload;

const LIGNE = { idMedicament: 'med-x', posologie: '1 cp', frequence: '2/j', dureeJours: 5 };
const ficheEnLigne = (statut = 'EN_CONSULTATION', idMedecin = 'med-1') =>
  ({ enLigne: true, rendezVous: { statut, idMedecin } });
const produit = (o: Record<string, unknown> = {}) => ({ estReglemente: false, interditADistance: null, ...o });

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  analyserPrescription.mockResolvedValue({ alertes: [], motifRequis: false });
  ordonnanceEnRedaction.mockResolvedValue({ id: 'ord-1' });
  prisma.medicament.findUnique.mockResolvedValue({ id: 'med-x', ...produit() });
  prisma.ligneOrdonnance.create.mockResolvedValue({ id: 'l-1', quantite: 1 });
  getValeursParametres.mockResolvedValue({ teleconsultation: { ouverte: true, numeroUrgence: '' }, prescription: { dureeValiditeJours: 30 } });
});

// ── La prescription sur une fiche en ligne ───────────────────────────

describe('prescrire sur une fiche en ligne', () => {
  it('le medecin de la seance, pendant la seance : la ligne est ajoutee', async () => {
    prisma.consultation.findUnique.mockResolvedValue(ficheEnLigne());
    await addOrdonnance(medecin, 'cons-1', LIGNE);
    expect(prisma.ligneOrdonnance.create).toHaveBeenCalled();
  });

  it('un produit reglemente est refuse d office, avec le message du cabinet', async () => {
    prisma.consultation.findUnique.mockResolvedValue(ficheEnLigne());
    prisma.medicament.findUnique.mockResolvedValue({ id: 'med-x', ...produit({ estReglemente: true }) });
    await expect(addOrdonnance(medecin, 'cons-1', LIGNE)).rejects.toThrow(MESSAGE_INTERDIT_A_DISTANCE);
    expect(prisma.ligneOrdonnance.create).not.toHaveBeenCalled();
  });

  it('un produit de la liste nationale est refuse', async () => {
    prisma.consultation.findUnique.mockResolvedValue(ficheEnLigne());
    prisma.medicament.findUnique.mockResolvedValue({ id: 'med-x', ...produit({ interditADistance: { idMedicament: 'med-x' } }) });
    await expect(addOrdonnance(medecin, 'cons-1', LIGNE)).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.ligneOrdonnance.create).not.toHaveBeenCalled();
  });

  it('apres « Terminer » : il faut une nouvelle consultation', async () => {
    prisma.consultation.findUnique.mockResolvedValue(ficheEnLigne('TERMINE'));
    await expect(addOrdonnance(medecin, 'cons-1', LIGNE)).rejects.toThrow(/nouvelle consultation/);
  });

  it('un autre medecin ne prescrit pas sur la fiche de la seance', async () => {
    prisma.consultation.findUnique.mockResolvedValue(ficheEnLigne());
    await expect(addOrdonnance(autreMedecin, 'cons-1', LIGNE)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('au cabinet, un produit reglemente se prescrit comme avant', async () => {
    prisma.consultation.findUnique.mockResolvedValue({ enLigne: false, rendezVous: null });
    prisma.medicament.findUnique.mockResolvedValue({ id: 'med-x', ...produit({ estReglemente: true }) });
    await addOrdonnance(medecin, 'cons-1', LIGNE);
    expect(prisma.ligneOrdonnance.create).toHaveBeenCalled();
  });

  it('les alertes disent tout de suite qu un produit est interdit a distance', async () => {
    prisma.consultation.findUnique.mockResolvedValue({ enLigne: true });
    prisma.medicament.findUnique.mockResolvedValue({ ...produit({ estReglemente: true }) });
    await expect(alertesPrescription(medecin, 'cons-1', 'med-x')).resolves.toMatchObject({ interditADistance: 'REGLEMENTE' });
    prisma.consultation.findUnique.mockResolvedValue({ enLigne: false });
    await expect(alertesPrescription(medecin, 'cons-1', 'med-x')).resolves.not.toHaveProperty('interditADistance');
  });

  it('le « Valider et signer » du cabinet ne s applique pas a une fiche en ligne', async () => {
    prisma.consultation.findUnique.mockResolvedValue({ id: 'cons-1', enLigne: true, idMedecinValideur: 'med-1', ordonnances: [], patient: { idUtilisateur: 'u' } });
    await expect(validerConsultation(medecin, 'cons-1', {})).rejects.toThrow(/terminez la seance/);
  });
});

describe('raisonInterditADistance', () => {
  it('reglemente, liste, ou rien', async () => {
    prisma.medicament.findUnique.mockResolvedValueOnce(produit({ estReglemente: true, interditADistance: { idMedicament: 'x' } }));
    await expect(raisonInterditADistance('x')).resolves.toBe('REGLEMENTE');
    prisma.medicament.findUnique.mockResolvedValueOnce(produit({ interditADistance: { idMedicament: 'x' } }));
    await expect(raisonInterditADistance('x')).resolves.toBe('LISTE');
    prisma.medicament.findUnique.mockResolvedValueOnce(produit());
    await expect(raisonInterditADistance('x')).resolves.toBeNull();
  });
});

// ── L'administration nationale ───────────────────────────────────────

describe('la liste nationale des interdits a distance', () => {
  const vue = { id: 'med-x', libelle: 'Produit X', dci: null, forme: null, dosage: null, numeroAmm: null, estReglemente: false, interditADistance: null };
  beforeEach(() => {
    prisma.medicament.findFirst.mockResolvedValue({ id: 'med-x', estReglemente: false });
    prisma.medicament.findUniqueOrThrow.mockResolvedValue(vue);
    prisma.utilisateur.findMany.mockResolvedValue([]);
  });

  it('l administration nationale ajoute, avec un motif ; le journal garde l identifiant, pas le nom', async () => {
    await ajouterInterdit(adminNational, 'med-x', '  Examen clinique indispensable  ');
    expect(prisma.medicamentInterditADistance.create).toHaveBeenCalledWith({
      data: { idMedicament: 'med-x', motif: 'Examen clinique indispensable', idAjoutePar: 'adm-n' },
    });
    const audit = prisma.journalAudit.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ action: 'MEDICAMENT_INTERDIT_DISTANCE_AJOUT', idRessource: 'med-x', idUtilisateur: 'adm-n' });
    expect(JSON.stringify(audit)).not.toContain('Produit X');
  });

  it('refuse sans motif, en double, ou a un autre role', async () => {
    await expect(ajouterInterdit(adminNational, 'med-x', 'non')).rejects.toBeInstanceOf(ValidationError);
    prisma.medicamentInterditADistance.findUnique.mockResolvedValue({ idMedicament: 'med-x' });
    await expect(ajouterInterdit(superAdmin, 'med-x', 'Motif valable')).rejects.toBeInstanceOf(ConflictError);
    for (const qui of [adminRegional, medecin]) {
      await expect(ajouterInterdit(qui, 'med-x', 'Motif valable')).rejects.toBeInstanceOf(ForbiddenError);
      await expect(listerInterdits(qui)).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  it('retirer : motive, au journal', async () => {
    prisma.medicamentInterditADistance.deleteMany.mockResolvedValue({ count: 1 });
    await retirerInterdit(adminNational, 'med-x', 'Erreur de saisie');
    expect(prisma.journalAudit.create.mock.calls[0][0].data).toMatchObject({
      action: 'MEDICAMENT_INTERDIT_DISTANCE_RETRAIT', metadonnees: { idMedicament: 'med-x', motifAdministration: 'Erreur de saisie' },
    });
  });
});

describe('la case « reglemente »', () => {
  beforeEach(() => {
    prisma.medicament.findUniqueOrThrow.mockResolvedValue({ id: 'med-x', libelle: 'Produit X', estReglemente: false, interditADistance: null });
    prisma.medicament.updateMany.mockResolvedValue({ count: 1 });
  });

  it('l administration nationale decoche, avec un motif ; source ADMIN au journal', async () => {
    prisma.medicament.findFirst.mockResolvedValue({ id: 'med-x', estReglemente: true });
    await definirReglemente(adminNational, 'med-x', false, 'Retire de la liste des stupefiants');
    expect(prisma.medicament.updateMany).toHaveBeenCalledWith({ where: { id: 'med-x', estReglemente: true }, data: { estReglemente: false } });
    expect(prisma.journalAudit.create.mock.calls[0][0].data).toMatchObject({
      action: 'MEDICAMENT_REGLEMENTE',
      metadonnees: { idMedicament: 'med-x', avant: true, apres: false, source: 'ADMIN', motifAdministration: 'Retire de la liste des stupefiants' },
    });
  });

  it('personne d autre ne decoche ; un motif est exige', async () => {
    prisma.medicament.findFirst.mockResolvedValue({ id: 'med-x', estReglemente: true });
    await expect(definirReglemente(adminRegional, 'med-x', false, 'Motif valable')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(definirReglemente(adminNational, 'med-x', false, '')).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.medicament.updateMany).not.toHaveBeenCalled();
  });

  it('sans changement, rien n est ecrit', async () => {
    prisma.medicament.findFirst.mockResolvedValue({ id: 'med-x', estReglemente: false });
    await definirReglemente(adminNational, 'med-x', false, 'Motif valable');
    expect(prisma.medicament.updateMany).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });
});

describe('l import du catalogue coche, jamais ne decoche', () => {
  const CSV = (reglemente: string) =>
    `libelle;numeroAmm;categorie;dci;forme;dosage;estReglemente\nProduit X;AMM-1;MEDICAMENT;dcix;comprime;10 mg;${reglemente}\n`;

  it('un produit coche a la main reste coche quand le fichier dit non', async () => {
    prisma.medicament.findFirst.mockResolvedValue({ id: 'med-x', idStructure: null, estReglemente: true });
    await importerReferentiel('medicaments', CSV('non'), false, 'adm-n');
    const data = prisma.medicament.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('estReglemente');
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });

  it('le fichier peut cocher : au journal avec la source IMPORT', async () => {
    prisma.medicament.findFirst.mockResolvedValue({ id: 'med-x', idStructure: null, estReglemente: false });
    await importerReferentiel('medicaments', CSV('oui'), false, 'adm-n');
    expect(prisma.medicament.update.mock.calls[0][0].data).toMatchObject({ estReglemente: true });
    expect(prisma.journalAudit.create.mock.calls[0][0].data).toMatchObject({
      action: 'MEDICAMENT_REGLEMENTE', idUtilisateur: 'adm-n', metadonnees: { idMedicament: 'med-x', avant: false, apres: true, source: 'IMPORT' },
    });
  });

  it('un produit cree coche par l import est trace ; la simulation n ecrit rien', async () => {
    prisma.medicament.findFirst.mockResolvedValue(null);
    prisma.medicament.create.mockResolvedValue({ id: 'med-n' });
    await importerReferentiel('medicaments', CSV('oui'), true, 'adm-n');
    expect(prisma.medicament.create).not.toHaveBeenCalled();
    await importerReferentiel('medicaments', CSV('oui'), false, 'adm-n');
    expect(prisma.medicament.create.mock.calls[0][0].data).toMatchObject({ estReglemente: true });
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees).toMatchObject({ idMedicament: 'med-n', source: 'IMPORT' });
  });
});

describe('l acceptation d une demande de produit coche, jamais ne decoche', () => {
  beforeEach(() => {
    prisma.demandeProduit.findUnique.mockResolvedValue({ id: 'dp-1', statut: 'EN_ATTENTE', idDemandeur: 'ph-1', numero: 'DP-1', libelle: 'X', dci: 'x', forme: 'f', dosage: 'd', nomCommercial: null, numeroAmm: null });
    prisma.demandeProduit.updateMany.mockResolvedValue({ count: 1 });
    prisma.demandeProduit.findUniqueOrThrow.mockResolvedValue({
      id: 'dp-1', numero: 'DP-1', statut: 'ACCEPTEE', libelle: 'X', dci: 'x', forme: 'f', dosage: 'd', nomCommercial: null, numeroAmm: null,
      motif: null, motifRefus: null, creeLe: new Date(), traiteLe: new Date(), medicament: { id: 'med-x', libelle: 'X' },
      structure: { id: 's', nom: 'Officine' }, demandeur: { prenom: 'A', nom: 'B' },
    });
  });

  it('rattachee a un produit existant non coche : cochee, source ACCEPTATION', async () => {
    prisma.medicament.findFirst.mockResolvedValue({ id: 'med-x', estReglemente: false });
    await accepterDemandeProduit(superAdmin, 'dp-1', { idMedicamentExistant: 'med-x', estReglemente: true } as never);
    expect(prisma.medicament.update).toHaveBeenCalledWith({ where: { id: 'med-x' }, data: { estReglemente: true } });
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees).toMatchObject({ idMedicament: 'med-x', apres: true, source: 'ACCEPTATION' });
  });

  it('estReglemente: false ne decoche pas un produit deja coche', async () => {
    prisma.medicament.findFirst.mockResolvedValue({ id: 'med-x', estReglemente: true });
    await accepterDemandeProduit(superAdmin, 'dp-1', { idMedicamentExistant: 'med-x', estReglemente: false } as never);
    expect(prisma.medicament.update).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });
});

// ── « Terminer » signe la fiche et ses ordonnances ───────────────────

describe('terminer la seance signe la fiche', () => {
  const HEURE = new Date('2026-12-20T10:00:00Z');
  const seance = (email: string | null) => ({
    id: 'rdv-1', prevuLe: HEURE, dureeMinutes: 20, statut: 'EN_CONSULTATION', mode: 'EN_LIGNE',
    entreSalleLe: HEURE, dansLaSalle: true, presenceConfirmeeLe: null,
    seanceDebutLe: HEURE, seanceFinLe: null, interrompueLe: null, raisonInterruption: null,
    temperatureDeclaree: null, poidsDeclareKg: null,
    idConsultation: 'cons-1', idEpisode: 'ep-1', idMedecin: 'med-1',
    medecin: { id: 'med-1', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN', photoUrl: null },
    patient: { id: 'pat-1', idUtilisateur: 'u-pat', utilisateur: { id: 'u-pat', prenom: 'Aissatou', nom: 'Bah', photoUrl: null, email, langue: 'fr' } },
    episode: { idStructure: 's', motif: 'Toux', factureVisite: null },
  });
  const FIN = new Date(HEURE.getTime() + 15 * 60_000);

  beforeEach(() => {
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });
    prisma.ordonnance.findMany.mockResolvedValue([{ id: 'ord-1', numero: 'OR-2026-000123', _count: { lignes: 2 } }]);
    prisma.ordonnance.updateMany.mockResolvedValue({ count: 1 });
  });

  it('fiche TERMINEE, ordonnances signees avec la validite du cabinet', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance('a@exemple.gn'));
    await terminerSeance(medecin, 'rdv-1', FIN);
    expect(prisma.consultation.update).toHaveBeenCalledWith({ where: { id: 'cons-1' }, data: { statut: 'TERMINEE', signeLe: FIN } });
    expect(prisma.ordonnance.findMany.mock.calls[0][0].where).toEqual({ idConsultation: 'cons-1', signePar: null, lignes: { some: {} } });
    const valide = new Date(FIN); valide.setDate(valide.getDate() + 30);
    expect(prisma.ordonnance.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['ord-1'] }, signePar: null }, data: { signePar: 'med-1', signeLe: FIN, valideJusquau: valide },
    });
    expect(lancerRecherchePharmacie).toHaveBeenCalledWith('ord-1');
  });

  it('journal : numero, medecin, nombre de lignes ; jamais un medicament', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance('a@exemple.gn'));
    await terminerSeance(medecin, 'rdv-1', FIN);
    const signee = prisma.journalAudit.create.mock.calls.map((c) => c[0].data).find((d) => d.action === 'TELECONSULTATION_ORDONNANCE_SIGNEE');
    expect(signee).toMatchObject({ idUtilisateur: 'med-1', idRessource: 'ord-1', metadonnees: { numero: 'OR-2026-000123', nombreLignes: 2 } });
    expect(Object.keys(signee.metadonnees).sort()).toEqual(['idRendezVous', 'nombreLignes', 'numero']);
  });

  it('le patient : notification et e-mail sans numero, sans code, sans etablissement ni medicament', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance('a@exemple.gn'));
    await terminerSeance(medecin, 'rdv-1', FIN);
    const avis = notifierSansBloquer.mock.calls.map((c) => c[0]).find((n) => n.type === 'ORDONNANCE_SIGNEE');
    expect(avis).toMatchObject({ idUtilisateur: 'u-pat', contenu: 'Une ordonnance est disponible dans votre espace.', lienAction: '/patient/ordonnances' });
    expect(envoyerCourrielOrdonnanceDisponible).toHaveBeenCalledWith({ destinataire: 'a@exemple.gn', prenomNom: 'Aissatou Bah', langue: 'fr' });
    expect(JSON.stringify([avis, envoyerCourrielOrdonnanceDisponible.mock.calls])).not.toMatch(/OR-2026|Toux/);
  });

  it('sans e-mail : l invitation a en ajouter un, pas d e-mail', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance(null));
    await terminerSeance(medecin, 'rdv-1', FIN);
    const avis = notifierSansBloquer.mock.calls.map((c) => c[0]).find((n) => n.type === 'ORDONNANCE_SIGNEE');
    expect(avis.contenu).toMatch(/Ajoutez une adresse e-mail/);
    expect(envoyerCourrielOrdonnanceDisponible).not.toHaveBeenCalled();
  });

  it('sans ordonnance : la fiche est signee, personne n est prevenu d une ordonnance', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance('a@exemple.gn'));
    prisma.ordonnance.findMany.mockResolvedValue([]);
    await terminerSeance(medecin, 'rdv-1', FIN);
    expect(prisma.consultation.update).toHaveBeenCalled();
    expect(prisma.ordonnance.updateMany).not.toHaveBeenCalled();
    expect(envoyerCourrielOrdonnanceDisponible).not.toHaveBeenCalled();
    expect(lancerRecherchePharmacie).not.toHaveBeenCalled();
  });

  it('le tableau de bord du medecin est rafraichi, comme au cabinet', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance('a@exemple.gn'));
    await terminerSeance(medecin, 'rdv-1', FIN);
    expect(cacheDel).toHaveBeenCalledWith('medecin:dashboard:med-1');
  });

  // Correction du 12/12 : la fin de seance et la signature se font d'un seul
  // coup. Ici, une vraie annulation : chaque ecriture faite dans la
  // transaction n'est gardee que si toute la transaction reussit.
  it('si la signature echoue, rien n est garde : la seance reste EN_CONSULTATION et Terminer reste possible', async () => {
    const base = { statutSeance: 'EN_CONSULTATION', statutFiche: 'EN_COURS' };
    prisma.rendezVous.findUnique.mockImplementation(async () => ({ ...seance('a@exemple.gn'), statut: base.statutSeance }));
    prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const brouillon = { ...base };
      const tx = {
        ...prisma,
        rendezVous: {
          ...prisma.rendezVous,
          updateMany: jest.fn(async ({ where, data }) => {
            if (where.statut !== brouillon.statutSeance) return { count: 0 };
            brouillon.statutSeance = data.statut;
            return { count: 1 };
          }),
        },
        consultation: { ...prisma.consultation, update: jest.fn(async ({ data }) => { brouillon.statutFiche = data.statut; }) },
      };
      const resultat = await fn(tx);
      Object.assign(base, brouillon);
      return resultat;
    });
    prisma.ordonnance.updateMany.mockRejectedValueOnce(new Error('connexion a la base perdue'));

    await expect(terminerSeance(medecin, 'rdv-1', FIN)).rejects.toThrow('connexion a la base perdue');
    expect(base).toEqual({ statutSeance: 'EN_CONSULTATION', statutFiche: 'EN_COURS' });
    expect(prisma.rendezVous.updateMany).not.toHaveBeenCalled();
    expect(terminerAppelsDeLaSeance).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
    expect(notifierSansBloquer).not.toHaveBeenCalled();

    // La base revient : « Terminer » marche et signe tout.
    await terminerSeance(medecin, 'rdv-1', FIN);
    expect(base).toEqual({ statutSeance: 'TERMINE', statutFiche: 'TERMINEE' });
    expect(prisma.ordonnance.updateMany).toHaveBeenCalledTimes(2);
  });
});
