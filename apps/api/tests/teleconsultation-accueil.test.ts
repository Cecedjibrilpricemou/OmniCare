// Lot T2 (2026-12-11) : l'accueil accepte les demandes de consultation en ligne.
//
// Chaque clinique choisit de la proposer (son responsable seul, au journal
// d'audit). L'accueil ou le responsable accepte en choisissant le medecin et
// l'heure, jamais le medecin seul ; un seul gagnant ; pas de chevauchement
// avec les autres rendez-vous du medecin, cabinet compris ; l'acte de la
// clinique est facture a l'acceptation. Le patient est prevenu dans son
// espace et par e-mail, jamais par SMS ; les rappels partent une seule fois.
import { DUREE_SEANCE_MAX, DUREE_SEANCE_MIN } from '@baobaoheath/shared-types';
import {
  accepterEnLigne, chevauchement, demandesEnLigne, envoyerRappelsTeleconsultation, refuserEnLigne, seancesAVenir,
} from '../src/services/teleconsultation-accueil.service';
import {
  consultationsProposees, definirReglesTeleconsultation, lireReglesTeleconsultation,
} from '../src/services/regles-teleconsultation.service';
import { accepterTeleconsultationSchema, reglesTeleconsultationSchema } from '../src/validators/api.schemas';
import { mesDemandes, versVue } from '../src/services/demande-rendez-vous.service';
import { JwtPayload } from '../src/types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn() },
    patientProfile: { findUnique: jest.fn() },
    demandeRendezVous: { findFirst: jest.fn(), findMany: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    reglesTeleconsultation: { findUnique: jest.fn(), findMany: jest.fn(), upsert: jest.fn() },
    acteTarife: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
    rendezVous: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    episodeSoins: { create: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/acces-dossier.service', () => ({ demanderAccesDossier: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(), envoyerSmsSimule: jest.fn() }));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn().mockResolvedValue('EP-1') }));
jest.mock('../src/services/facture-visite.service', () => ({ facturerConsultation: jest.fn() }));
jest.mock('../src/services/email.service', () => ({ envoyerCourrielTeleconsultation: jest.fn() }));
jest.mock('../src/services/parametres.service', () => {
  const vrai = jest.requireActual('../src/services/parametres.service');
  return { ...vrai, getValeursParametres: jest.fn(), getIdentitePlateforme: jest.fn() };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M; findFirst: M };
    patientProfile: { findUnique: M };
    demandeRendezVous: { findFirst: M; findMany: M; findUniqueOrThrow: M; update: M; updateMany: M };
    reglesTeleconsultation: { findUnique: M; findMany: M; upsert: M };
    acteTarife: { findFirst: M; findMany: M; count: M; updateMany: M };
    rendezVous: { findFirst: M; findUnique: M; findMany: M; create: M; updateMany: M };
    episodeSoins: { create: M };
    journalAudit: { create: M };
    $transaction: M;
  };
};
const { getValeursParametres } = jest.requireMock('../src/services/parametres.service') as { getValeursParametres: M };
const { notifierSansBloquer, envoyerSmsSimule } = jest.requireMock('../src/services/notification.service') as { notifierSansBloquer: M; envoyerSmsSimule: M };
const { facturerConsultation } = jest.requireMock('../src/services/facture-visite.service') as { facturerConsultation: M };
const { envoyerCourrielTeleconsultation } = jest.requireMock('../src/services/email.service') as { envoyerCourrielTeleconsultation: M };
const { demanderAccesDossier } = jest.requireMock('../src/services/acces-dossier.service') as { demanderAccesDossier: M };

const agent: JwtPayload = { userId: 'agent-1', role: 'AGENT_ACCUEIL' } as JwtPayload;
const responsable: JwtPayload = { userId: 'resp-1', role: 'ADMIN_STRUCTURE' } as JwtPayload;
const medecinSeul: JwtPayload = { userId: 'med-1', role: 'MEDECIN' } as JwtPayload;

const DANS_3_JOURS = () => new Date(Date.now() + 3 * 24 * 3600 * 1000);
const REGLES = { proposee: true, idActe: null, dureeMinutes: 20, delaiAnnulationHeures: 2, remboursementTardifPourcent: 0 };
/** Lot T7 : le patient a choisi sa consultation, et vu son prix. */
const DEMANDE = { id: 'dr-1', statut: 'EN_ATTENTE', motif: 'Toux', idPatient: 'pat-1', idActeEnLigne: 'acte-2', prixEnLigneGnf: 120_000 };

const ligneDemande = (extra: Record<string, unknown> = {}) => ({
  id: 'dr-1', motif: 'Toux', statut: 'ACCEPTEE', creeLe: new Date(), traiteeLe: new Date(), motifRefus: null,
  patient: { id: 'pat-1', dateNaissance: new Date('1990-01-01'), sexe: 'F', utilisateur: { prenom: 'Aissatou', nom: 'Bah', telephone: '620' } },
  structure: { id: 'struct-A', nom: 'Clinique A', prefecture: 'Conakry' },
  medecin: null, episode: null, mode: 'EN_LIGNE', preparation: null,
  ...extra,
});

const seance = (email: string | null, reste = 150_000) => ({
  id: 'rdv-1', prevuLe: DANS_3_JOURS(), dureeMinutes: 20, statut: 'PLANIFIE',
  medecin: { id: 'med-1', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
  patient: { id: 'pat-1', utilisateur: { id: 'u-pat', prenom: 'Aissatou', nom: 'Bah', email, langue: 'fr' } },
  episode: { factureVisite: { id: 'fv-1', statut: 'OUVERTE', totalGnf: 150_000, remiseGnf: 0, payeGnf: 150_000 - reste, partAssureurGnf: 0 } },
});

beforeEach(() => {
  jest.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  getValeursParametres.mockResolvedValue({ teleconsultation: { ouverte: true, numeroUrgence: '' } });
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'struct-A', medecinProfile: null });
  prisma.demandeRendezVous.findFirst.mockResolvedValue(DEMANDE);
  prisma.demandeRendezVous.updateMany.mockResolvedValue({ count: 1 });
  prisma.demandeRendezVous.findUniqueOrThrow.mockResolvedValue(ligneDemande());
  prisma.reglesTeleconsultation.findUnique.mockResolvedValue(REGLES);
  prisma.acteTarife.count.mockResolvedValue(2);
  prisma.utilisateur.findFirst.mockResolvedValue({ id: 'med-1', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' });
  prisma.rendezVous.findFirst.mockResolvedValue(null);
  prisma.rendezVous.create.mockResolvedValue({ id: 'rdv-1' });
  prisma.rendezVous.findUnique.mockResolvedValue(seance('a@exemple.gn'));
  prisma.episodeSoins.create.mockResolvedValue({ id: 'ep-1' });
  notifierSansBloquer.mockResolvedValue(undefined);
  envoyerCourrielTeleconsultation.mockResolvedValue(undefined);
});

// ── Les reglages de la clinique ──────────────────────────────────────

describe('les reglages de la clinique : le responsable seul', () => {
  beforeEach(() => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'struct-A', structure: { type: 'CLINIQUE' } });
    prisma.acteTarife.count.mockResolvedValue(1);
    prisma.acteTarife.findMany.mockResolvedValue([{ id: 'acte-1', libelle: 'Consultation generale', prixGnf: 150_000, proposeEnLigne: false }]);
    prisma.reglesTeleconsultation.findUnique.mockResolvedValue(null);
  });

  const reglage = (extra: Record<string, unknown> = {}) => ({
    proposee: true, idsActesEnLigne: ['acte-1'], dureeMinutes: 20, delaiAnnulationHeures: 2, remboursementTardifPourcent: 0, ...extra,
  });

  it('lit des reglages fermes par defaut, 20 minutes', async () => {
    const r = await lireReglesTeleconsultation('resp-1');
    expect(r).toMatchObject({ proposee: false, dureeMinutes: 20, ouverteNationalement: true });
    expect(r.actes).toEqual([{ id: 'acte-1', libelle: 'Consultation generale', prixGnf: 150_000, proposeEnLigne: false }]);
    expect(prisma.acteTarife.findMany.mock.calls[0][0].where).toMatchObject({ idStructure: 'struct-A', actif: true, categorie: 'CONSULTATION' });
  });

  it.each(['AGENT_ACCUEIL', 'CAISSIER', 'MEDECIN'])('%s ne change rien, meme avec une delegation des tarifs', async (role) => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role, idStructure: 'struct-A', structure: { type: 'CLINIQUE' } });
    await expect(definirReglesTeleconsultation('x', reglage())).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.reglesTeleconsultation.upsert).not.toHaveBeenCalled();
  });

  it('ecrit le changement au journal d audit, avant et apres, consultations comprises', async () => {
    prisma.reglesTeleconsultation.findUnique.mockResolvedValueOnce({ proposee: false, dureeMinutes: 20, delaiAnnulationHeures: 2, remboursementTardifPourcent: 0 });
    prisma.acteTarife.findMany.mockResolvedValueOnce([]);
    prisma.acteTarife.count.mockResolvedValue(2);
    await definirReglesTeleconsultation('resp-1', reglage({ idsActesEnLigne: ['acte-2', 'acte-1'], dureeMinutes: 30 }));
    expect(prisma.reglesTeleconsultation.upsert).toHaveBeenCalled();
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'REGLAGE_TELECONSULTATION', idRessource: 'struct-A', idUtilisateur: 'resp-1',
        metadonnees: {
          avant: { proposee: false, dureeMinutes: 20, delaiAnnulationHeures: 2, remboursementTardifPourcent: 0, idsActesEnLigne: [] },
          apres: { proposee: true, dureeMinutes: 30, delaiAnnulationHeures: 2, remboursementTardifPourcent: 0, idsActesEnLigne: ['acte-1', 'acte-2'] },
        },
      }),
    });
  });

  // Lot T7 : les cochees le sont, toutes les autres de la clinique ne le sont plus.
  it('coche les consultations choisies et decoche les autres de la clinique', async () => {
    prisma.acteTarife.count.mockResolvedValue(2);
    await definirReglesTeleconsultation('resp-1', reglage({ idsActesEnLigne: ['acte-1', 'acte-2'] }));
    expect(prisma.acteTarife.updateMany).toHaveBeenCalledWith({
      where: { idStructure: 'struct-A', proposeEnLigne: true, id: { notIn: ['acte-1', 'acte-2'] } },
      data: { proposeEnLigne: false },
    });
    expect(prisma.acteTarife.updateMany).toHaveBeenCalledWith({
      where: { idStructure: 'struct-A', id: { in: ['acte-1', 'acte-2'] } },
      data: { proposeEnLigne: true },
    });
  });

  it('refuse une consultation qui n est pas active dans la clinique', async () => {
    prisma.acteTarife.count.mockResolvedValue(0);
    await expect(definirReglesTeleconsultation('resp-1', reglage({ idsActesEnLigne: ['acte-x'] }))).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.acteTarife.count.mock.calls[0][0].where).toMatchObject({ idStructure: 'struct-A', actif: true, categorie: 'CONSULTATION' });
    expect(prisma.reglesTeleconsultation.upsert).not.toHaveBeenCalled();
  });

  it('refuse de proposer sans consultation cochee : le patient n aurait rien a choisir', async () => {
    await expect(definirReglesTeleconsultation('resp-1', reglage({ idsActesEnLigne: [] }))).rejects.toBeInstanceOf(ValidationError);
  });

  it('fermer sans consultation cochee est permis', async () => {
    await expect(definirReglesTeleconsultation('resp-1', reglage({ proposee: false, idsActesEnLigne: [] }))).resolves.toBeDefined();
  });

  it.each([DUREE_SEANCE_MIN - 1, DUREE_SEANCE_MAX + 1, 15.5])('refuse une duree de %s minutes', async (duree) => {
    await expect(definirReglesTeleconsultation('resp-1', reglage({ proposee: false, idsActesEnLigne: [], dureeMinutes: duree }))).rejects.toBeInstanceOf(ValidationError);
    expect(reglesTeleconsultationSchema.safeParse(reglage({ proposee: false, idsActesEnLigne: [], dureeMinutes: duree })).success).toBe(false);
  });

  it('le schema refuse un champ inconnu, et l ancien acte unique', () => {
    expect(reglesTeleconsultationSchema.safeParse(reglage({ prixGnf: 1 })).success).toBe(false);
    expect(reglesTeleconsultationSchema.safeParse({ ...reglage(), idActe: 'a' }).success).toBe(false);
  });

  it('donne au patient les consultations de chaque clinique qui la propose, du moins cher au plus cher', async () => {
    prisma.acteTarife.findMany.mockResolvedValue([
      { id: 'acte-1', libelle: 'Generale', prixGnf: 100_000, idStructure: 'struct-A' },
      { id: 'acte-2', libelle: 'Specialiste', prixGnf: 200_000, idStructure: 'struct-A' },
      { id: 'acte-9', libelle: 'Generale', prixGnf: 90_000, idStructure: 'struct-B' },
    ]);
    expect(await consultationsProposees()).toEqual({
      'struct-A': [{ id: 'acte-1', libelle: 'Generale', prixGnf: 100_000 }, { id: 'acte-2', libelle: 'Specialiste', prixGnf: 200_000 }],
      'struct-B': [{ id: 'acte-9', libelle: 'Generale', prixGnf: 90_000 }],
    });
    const args = prisma.acteTarife.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      actif: true, categorie: 'CONSULTATION', proposeEnLigne: true,
      structure: { estActive: true, reglesTeleconsultation: { is: { proposee: true } } },
    });
    expect(args.orderBy).toEqual([{ prixGnf: 'asc' }, { libelle: 'asc' }]);
  });
});

// ── Accepter ─────────────────────────────────────────────────────────

describe('accepter une demande en ligne', () => {
  const dto = () => ({ idMedecin: 'med-1', prevuLe: DANS_3_JOURS().toISOString() });

  it('ouvre la visite, cree le rendez-vous en ligne et facture la consultation choisie, au prix vu', async () => {
    await accepterEnLigne(agent, 'dr-1', dto());
    expect(prisma.demandeRendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'dr-1', statut: 'EN_ATTENTE' },
      data: expect.objectContaining({ statut: 'ACCEPTEE', idTraitePar: 'agent-1', idMedecin: 'med-1' }),
    });
    expect(prisma.episodeSoins.create.mock.calls[0][0].data).toMatchObject({ idOuvertPar: 'agent-1', idResponsable: 'med-1', idStructure: 'struct-A' });
    expect(prisma.rendezVous.create.mock.calls[0][0].data).toMatchObject({
      mode: 'EN_LIGNE', dureeMinutes: 20, idMedecin: 'med-1', rappel24h: false, rappel1h: false,
    });
    expect(facturerConsultation).toHaveBeenCalledWith(prisma, { id: 'ep-1', idStructure: 'struct-A', idPatient: 'pat-1' }, 'acte-2', 'agent-1', 120_000);
    expect(demanderAccesDossier).toHaveBeenCalled();
  });

  // Une demande envoyee avant le lot T7 n'a pas de choix : l'ancien acte de
  // la clinique, au prix du moment.
  it('une demande d avant le choix du patient garde l ancien acte de la clinique', async () => {
    prisma.demandeRendezVous.findFirst.mockResolvedValue({ ...DEMANDE, idActeEnLigne: null, prixEnLigneGnf: null });
    prisma.reglesTeleconsultation.findUnique.mockResolvedValue({ ...REGLES, idActe: 'acte-1' });
    await accepterEnLigne(agent, 'dr-1', dto());
    expect(facturerConsultation).toHaveBeenCalledWith(prisma, { id: 'ep-1', idStructure: 'struct-A', idPatient: 'pat-1' }, 'acte-1', 'agent-1', undefined);
  });

  // 2026-12-26 : l'accueil peut faire un geste, jamais monter le prix vu.
  it('baisse le prix avec un motif : facture au nouveau prix, note au journal', async () => {
    await accepterEnLigne(agent, 'dr-1', { ...dto(), prixGnf: 80_000, motifPrix: 'Patient demuni' });
    expect(facturerConsultation).toHaveBeenCalledWith(prisma, expect.anything(), 'acte-2', 'agent-1', 80_000);
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'PRIX_TELECONSULTATION_BAISSE', idRessource: 'dr-1', idUtilisateur: 'agent-1',
      metadonnees: expect.objectContaining({ avantGnf: 120_000, apresGnf: 80_000, motif: 'Patient demuni' }),
    }) });
  });

  it.each([
    ['le meme prix', 120_000, 'Geste'],
    ['plus cher', 150_000, 'Geste'],
    ['sans motif', 80_000, ' '],
  ])('refuse %s, et rien n est cree', async (_cas, prixGnf, motifPrix) => {
    await expect(accepterEnLigne(agent, 'dr-1', { ...dto(), prixGnf, motifPrix })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.demandeRendezVous.updateMany).not.toHaveBeenCalled();
    expect(facturerConsultation).not.toHaveBeenCalled();
  });

  it('une demande d avant le choix : la baisse se compare au tarif du moment', async () => {
    prisma.demandeRendezVous.findFirst.mockResolvedValue({ ...DEMANDE, idActeEnLigne: null, prixEnLigneGnf: null });
    prisma.reglesTeleconsultation.findUnique.mockResolvedValue({ ...REGLES, idActe: 'acte-1' });
    prisma.acteTarife.findFirst.mockResolvedValue({ prixGnf: 50_000 });
    await expect(accepterEnLigne(agent, 'dr-1', { ...dto(), prixGnf: 60_000, motifPrix: 'Geste' })).rejects.toBeInstanceOf(ValidationError);
    await accepterEnLigne(agent, 'dr-1', { ...dto(), prixGnf: 40_000, motifPrix: 'Geste' });
    expect(facturerConsultation).toHaveBeenCalledWith(prisma, expect.anything(), 'acte-1', 'agent-1', 40_000);
  });

  it('sans choix ni ancien acte : refuser, rien n est cree', async () => {
    prisma.demandeRendezVous.findFirst.mockResolvedValue({ ...DEMANDE, idActeEnLigne: null, prixEnLigneGnf: null });
    await expect(accepterEnLigne(agent, 'dr-1', dto())).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.demandeRendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('refuse dans une clinique qui n a plus aucune consultation en ligne', async () => {
    prisma.acteTarife.count.mockResolvedValue(0);
    await expect(accepterEnLigne(agent, 'dr-1', dto())).rejects.toBeInstanceOf(ConflictError);
  });

  // Lot T6 : la regle d'annulation est figee sur la seance comme le prix.
  it('fige la regle d annulation de la clinique sur la seance', async () => {
    prisma.reglesTeleconsultation.findUnique.mockResolvedValue({ ...REGLES, delaiAnnulationHeures: 6, remboursementTardifPourcent: 25 });
    await accepterEnLigne(agent, 'dr-1', dto());
    expect(prisma.rendezVous.create.mock.calls[0][0].data).toMatchObject({ delaiAnnulationHeures: 6, remboursementTardifPourcent: 25 });
  });

  it('le responsable de la clinique accepte aussi', async () => {
    await expect(accepterEnLigne(responsable, 'dr-1', dto())).resolves.toBeDefined();
  });

  it('jamais le medecin seul', async () => {
    await expect(accepterEnLigne(medecinSeul, 'dr-1', dto())).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.demandeRendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('un seul gagnant : le second recoit un conflit et rien n est cree', async () => {
    prisma.demandeRendezVous.updateMany.mockResolvedValue({ count: 0 });
    await expect(accepterEnLigne(agent, 'dr-1', dto())).rejects.toBeInstanceOf(ConflictError);
    expect(prisma.episodeSoins.create).not.toHaveBeenCalled();
    expect(facturerConsultation).not.toHaveBeenCalled();
  });

  it('refuse un rendez-vous du medecin qui chevauche, au cabinet compris', async () => {
    const prevuLe = DANS_3_JOURS();
    prisma.rendezVous.findFirst.mockResolvedValue({ prevuLe: new Date(prevuLe.getTime() + 10 * 60 * 1000) });
    await expect(accepterEnLigne(agent, 'dr-1', { idMedecin: 'med-1', prevuLe: prevuLe.toISOString() })).rejects.toBeInstanceOf(ConflictError);
    const where = prisma.rendezVous.findFirst.mock.calls[0][0].where;
    // Aucun filtre sur le mode : un rendez-vous au cabinet occupe aussi le medecin.
    expect(where.mode).toBeUndefined();
    expect(where).toMatchObject({ idMedecin: 'med-1', statut: { in: ['PLANIFIE', 'PRESENT', 'EN_CONSULTATION'] } });
    expect(where.prevuLe.gt.getTime()).toBe(prevuLe.getTime() - 20 * 60 * 1000);
    expect(where.prevuLe.lt.getTime()).toBe(prevuLe.getTime() + 20 * 60 * 1000);
    expect(prisma.demandeRendezVous.updateMany).not.toHaveBeenCalled();
  });

  it('chevauchement rend le rendez-vous trouve, ou rien', async () => {
    expect(await chevauchement('med-1', new Date(), 20)).toBeNull();
  });

  it('refuse dans une clinique qui ne la propose plus', async () => {
    prisma.reglesTeleconsultation.findUnique.mockResolvedValue({ ...REGLES, proposee: false });
    await expect(accepterEnLigne(agent, 'dr-1', dto())).rejects.toBeInstanceOf(ConflictError);
  });

  it('refuse quand le pays l a fermee', async () => {
    getValeursParametres.mockResolvedValue({ teleconsultation: { ouverte: false, numeroUrgence: '' } });
    await expect(accepterEnLigne(agent, 'dr-1', dto())).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuse une heure passee et un medecin d ailleurs', async () => {
    await expect(accepterEnLigne(agent, 'dr-1', { idMedecin: 'med-1', prevuLe: '2020-01-01T10:00:00Z' })).rejects.toBeInstanceOf(ValidationError);
    prisma.utilisateur.findFirst.mockResolvedValue(null);
    await expect(accepterEnLigne(agent, 'dr-1', dto())).rejects.toBeInstanceOf(ValidationError);
  });

  it('ne touche qu aux demandes en ligne de sa clinique', async () => {
    prisma.demandeRendezVous.findFirst.mockResolvedValue(null);
    await expect(accepterEnLigne(agent, 'dr-1', dto())).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.demandeRendezVous.findFirst.mock.calls[0][0].where).toEqual({ id: 'dr-1', idStructure: 'struct-A', mode: 'EN_LIGNE' });
  });

  it('previent le patient dans son espace et par e-mail, a payer avant l heure, jamais par SMS', async () => {
    await accepterEnLigne(agent, 'dr-1', dto());
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'u-pat', lienAction: '/patient/paiements',
      contenu: expect.stringContaining("A payer avant l'heure de la seance"),
    }));
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({
      type: 'FIXEE', destinataire: 'a@exemple.gn', medecin: 'Dr Mamadou Diallo', resteGnf: 150_000,
    }));
    // Ni etablissement ni motif dans l'e-mail.
    const envoye = JSON.stringify(envoyerCourrielTeleconsultation.mock.calls[0][0]);
    expect(envoye).not.toContain('Clinique A');
    expect(envoye).not.toContain('Toux');
    // Le medecin est prevenu aussi.
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'med-1', lienAction: '/medecin/agenda' }));
  });

  it('sans e-mail : la notification l invite a en ajouter un', async () => {
    prisma.rendezVous.findUnique.mockResolvedValue(seance(null));
    await accepterEnLigne(agent, 'dr-1', dto());
    expect(envoyerCourrielTeleconsultation).not.toHaveBeenCalled();
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({
      idUtilisateur: 'u-pat', contenu: expect.stringContaining('Ajoutez une adresse e-mail'),
    }));
  });

  it('une seance fixee pour dans 30 minutes ne recevra pas de rappel en plus', async () => {
    await accepterEnLigne(agent, 'dr-1', { idMedecin: 'med-1', prevuLe: new Date(Date.now() + 30 * 60 * 1000).toISOString() });
    expect(prisma.rendezVous.create.mock.calls[0][0].data).toMatchObject({ rappel24h: true, rappel1h: true });
  });

  it('le schema exige le medecin et l heure, rien d autre', () => {
    expect(accepterTeleconsultationSchema.safeParse({ idMedecin: 'm', prevuLe: '2026-12-20T10:00:00Z' }).success).toBe(true);
    expect(accepterTeleconsultationSchema.safeParse({ prevuLe: '2026-12-20T10:00:00Z' }).success).toBe(false);
    expect(accepterTeleconsultationSchema.safeParse({ idMedecin: 'm', prevuLe: 'x', prixGnf: 0 }).success).toBe(false);
  });
});

// ── Refuser ──────────────────────────────────────────────────────────

describe('refuser une demande en ligne', () => {
  beforeEach(() => {
    prisma.utilisateur.findFirst.mockResolvedValue({ id: 'u-pat', prenom: 'Aissatou', nom: 'Bah', email: 'a@exemple.gn', langue: 'fr' });
  });

  it('garde le motif pour l espace du patient, pas pour la notification ni l e-mail', async () => {
    await refuserEnLigne(agent, 'dr-1', 'Aucun medecin disponible cette semaine');
    expect(prisma.demandeRendezVous.updateMany).toHaveBeenCalledWith({
      where: { id: 'dr-1', statut: 'EN_ATTENTE' },
      data: expect.objectContaining({ statut: 'REFUSEE', motifRefus: 'Aucun medecin disponible cette semaine', idTraitePar: 'agent-1' }),
    });
    expect(JSON.stringify(notifierSansBloquer.mock.calls)).not.toContain('Aucun medecin');
    expect(envoyerCourrielTeleconsultation).toHaveBeenCalledWith(expect.objectContaining({ type: 'REFUSEE' }));
    expect(JSON.stringify(envoyerCourrielTeleconsultation.mock.calls)).not.toContain('Aucun medecin');
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  it('exige un motif', async () => {
    await expect(refuserEnLigne(agent, 'dr-1', '  ')).rejects.toBeInstanceOf(ValidationError);
  });

  it('un seul gagnant', async () => {
    prisma.demandeRendezVous.updateMany.mockResolvedValue({ count: 0 });
    await expect(refuserEnLigne(agent, 'dr-1', 'Pas de medecin')).rejects.toBeInstanceOf(ConflictError);
  });

  it('jamais le medecin seul', async () => {
    await expect(refuserEnLigne(medecinSeul, 'dr-1', 'Pas de medecin')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

// ── Les listes de l'onglet ───────────────────────────────────────────

describe('l onglet Teleconsultations', () => {
  it('les demandes en ligne en attente de la clinique, la plus ancienne d abord', async () => {
    prisma.demandeRendezVous.findMany.mockResolvedValue([]);
    await demandesEnLigne(agent);
    const { where, orderBy } = prisma.demandeRendezVous.findMany.mock.calls[0][0];
    expect(where).toEqual({ idStructure: 'struct-A', statut: 'EN_ATTENTE', mode: 'EN_LIGNE' });
    expect(orderBy).toEqual({ creeLe: 'asc' });
  });

  it('les seances a venir disent payee ou a payer', async () => {
    prisma.rendezVous.findMany.mockResolvedValue([seance('a@exemple.gn'), { ...seance(null, 0), id: 'rdv-2' }]);
    const [aPayer, payee] = await seancesAVenir(agent);
    expect(aPayer).toMatchObject({ idRendezVous: 'rdv-1', montantGnf: 150_000, resteGnf: 150_000, payee: false, patient: { prenom: 'Aissatou' } });
    expect(payee).toMatchObject({ idRendezVous: 'rdv-2', resteGnf: 0, payee: true });
    expect(prisma.rendezVous.findMany.mock.calls[0][0].where).toMatchObject({ mode: 'EN_LIGNE', episode: { idStructure: 'struct-A' } });
  });
});

// ── Les rappels ──────────────────────────────────────────────────────

describe('les rappels : la veille et une heure avant, une seule fois', () => {
  const maintenant = new Date('2026-12-20T08:00:00Z');

  beforeEach(() => {
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 1 });
  });

  it('envoie le rappel d une heure et celui de la veille', async () => {
    prisma.rendezVous.findMany
      .mockResolvedValueOnce([{ id: 'rdv-1h' }])
      .mockResolvedValueOnce([{ id: 'rdv-veille' }]);
    const r = await envoyerRappelsTeleconsultation(maintenant);
    expect(r).toEqual({ veille: 1, uneHeure: 1 });

    const [uneHeure, veille] = prisma.rendezVous.findMany.mock.calls.map((c) => c[0].where);
    expect(uneHeure).toMatchObject({ mode: 'EN_LIGNE', statut: 'PLANIFIE', rappel1h: false });
    expect(uneHeure.prevuLe.lte.getTime()).toBe(maintenant.getTime() + 3600 * 1000);
    expect(veille).toMatchObject({ mode: 'EN_LIGNE', statut: 'PLANIFIE', rappel24h: false });
    expect(veille.prevuLe.gt.getTime()).toBe(maintenant.getTime() + 3600 * 1000);
    expect(veille.prevuLe.lte.getTime()).toBe(maintenant.getTime() + 24 * 3600 * 1000);

    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({ where: { id: 'rdv-1h', rappel1h: false }, data: { rappel1h: true, rappel24h: true } });
    expect(prisma.rendezVous.updateMany).toHaveBeenCalledWith({ where: { id: 'rdv-veille', rappel24h: false }, data: { rappel24h: true } });
    const types = envoyerCourrielTeleconsultation.mock.calls.map((c) => c[0].type);
    expect(types).toEqual(['RAPPEL_1H', 'RAPPEL_VEILLE']);
    expect(envoyerSmsSimule).not.toHaveBeenCalled();
  });

  it('un rappel deja coche par un autre serveur ne repart pas', async () => {
    prisma.rendezVous.findMany.mockResolvedValueOnce([{ id: 'rdv-1h' }]).mockResolvedValueOnce([]);
    prisma.rendezVous.updateMany.mockResolvedValue({ count: 0 });
    expect(await envoyerRappelsTeleconsultation(maintenant)).toEqual({ veille: 0, uneHeure: 0 });
    expect(notifierSansBloquer).not.toHaveBeenCalled();
    expect(envoyerCourrielTeleconsultation).not.toHaveBeenCalled();
  });

  it('un rappel sans e-mail reste dans l espace du patient', async () => {
    prisma.rendezVous.findMany.mockResolvedValueOnce([{ id: 'rdv-1h' }]).mockResolvedValueOnce([]);
    prisma.rendezVous.findUnique.mockResolvedValue(seance(null, 0));
    await envoyerRappelsTeleconsultation(maintenant);
    expect(envoyerCourrielTeleconsultation).not.toHaveBeenCalled();
    expect(notifierSansBloquer).toHaveBeenCalledWith(expect.objectContaining({ idUtilisateur: 'u-pat', lienAction: '/patient/rendez-vous' }));
  });
});

// ── Lot T4 (correction du 2026-12-12) : les declarations du patient ──
//
// La temperature et le poids que le patient declare dans la salle sont des
// donnees medicales : seuls le patient et le medecin de la seance les recoivent.
// L'accueil et le responsable de la clinique, jamais.

describe('les declarations du patient ne vont pas a l accueil', () => {
  const declaree = { temperatureDeclaree: 38.5, poidsDeclareKg: 70 };

  it('les seances de l onglet accueil ne les demandent ni ne les renvoient', async () => {
    // Meme si la base les renvoyait, la vue ne les recopie pas.
    prisma.rendezVous.findMany.mockResolvedValue([{ ...seance('a@exemple.gn'), ...declaree }]);
    for (const qui of [agent, responsable]) {
      const [s] = await seancesAVenir(qui);
      expect(s).not.toHaveProperty('temperatureDeclaree');
      expect(s).not.toHaveProperty('poidsDeclareKg');
      expect(JSON.stringify(s)).not.toContain('38.5');
    }
    const select = prisma.rendezVous.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('temperatureDeclaree');
    expect(select).not.toHaveProperty('poidsDeclareKg');
  });

  const avecSeance = () => ligneDemande({
    episode: {
      id: 'ep-1', numero: 'EP-1',
      rendezVous: [{ ...seance(null), entreSalleLe: null, dansLaSalle: false, presenceConfirmeeLe: null,
        seanceDebutLe: null, seanceFinLe: null, interrompueLe: null, raisonInterruption: null, ...declaree }],
      factureVisite: seance(null).episode.factureVisite,
    },
  });

  it('la demande vue par l accueil (ou le medecin) ne les porte pas', () => {
    const v = versVue(avecSeance() as never);
    expect(v.seance).toBeTruthy();
    expect(v.seance).not.toHaveProperty('temperatureDeclaree');
    expect(v.seance).not.toHaveProperty('poidsDeclareKg');
  });

  it('le patient, lui, retrouve ce qu il a declare', async () => {
    prisma.patientProfile.findUnique.mockResolvedValue({ id: 'pat-1', idStructurePreferee: null });
    prisma.demandeRendezVous.findMany.mockResolvedValue([avecSeance()]);
    prisma.rendezVous.findMany.mockResolvedValue([{ id: 'rdv-1', ...declaree }]);
    const [d] = await mesDemandes('u-pat');
    expect(d!.seance).toMatchObject(declaree);
    expect(prisma.rendezVous.findMany.mock.calls[0][0]).toMatchObject({ where: { id: { in: ['rdv-1'] } } });
  });
});
