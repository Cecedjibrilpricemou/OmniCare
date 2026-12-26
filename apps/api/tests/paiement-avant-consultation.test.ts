// Paiement avant consultation (decision du 2026-12-26).
//
// Le reglage « Avant la consultation » de la caisse clinique ne bloquait rien :
// le medecin ouvrait la consultation d'un patient qui n'avait pas paye. Il
// bloque desormais, avec des portes ouvertes : une admission en urgence, une
// dispense notee par l'accueil (accident, enfant, personne agee...), ou le
// medecin qui consulte quand meme en disant pourquoi. La facture reste due.
import { creerEpisode, ouvrirConsultationDeLEpisode } from '../src/services/hopital.service';
import { AppError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => ({
  prisma: {
    utilisateur: { findUnique: jest.fn() },
    episodeSoins: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    consultation: { findFirst: jest.fn(), create: jest.fn(), findUniqueOrThrow: jest.fn() },
    factureVisite: { findUnique: jest.fn() },
    journalAudit: { create: jest.fn() },
    patientProfile: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn() }));
jest.mock('../src/services/notification.service', () => ({ notifierSansBloquer: jest.fn(), envoyerSmsSimule: jest.fn() }));
jest.mock('../src/services/parametres.service', () => ({
  getValeursParametres: jest.fn().mockResolvedValue({}),
  getIdentitePlateforme: jest.fn().mockResolvedValue({ nom: 'KENEYA' }),
}));
const regles = { paiementAvantConsultation: true };
jest.mock('../src/services/tarifs-clinique.service', () => ({
  ...jest.requireActual('../src/services/tarifs-clinique.service'),
  lireReglesDeLaStructure: async () => regles,
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    utilisateur: { findUnique: M };
    episodeSoins: { findFirst: M; update: M; updateMany: M };
    consultation: { findFirst: M; create: M; findUniqueOrThrow: M };
    factureVisite: { findUnique: M };
    journalAudit: { create: M };
    patientProfile: { findUnique: M };
    $transaction: M;
  };
};

const MEDECIN = { userId: 'u-med', role: 'MEDECIN', sessionId: 's' } as never;

const EPISODE = {
  id: 'e1', numero: 'EP-2026-000001', idPatient: 'p1', idStructure: 'hop1',
  motif: 'douleurs abdominales', statut: 'OUVERT', dispensePaiementMotif: null,
  idResponsable: 'u-med', responsable: { id: 'u-med', prenom: 'Ibrahima', nom: 'Camara', role: 'MEDECIN' },
};

/** La facture de la visite : un ticket de 50 000 GNF, rien de paye. */
const facture = (etat: { payeGnf?: number; categories?: string[] } = {}) => ({
  totalGnf: 50000, remiseGnf: 0, partAssureurGnf: 0, payeGnf: etat.payeGnf ?? 0,
  lignes: (etat.categories ?? ['CONSULTATION']).map((categorie) => ({ categorie })),
});

beforeEach(() => {
  jest.clearAllMocks();
  regles.paiementAvantConsultation = true;
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'hop1', medecinProfile: { idStructure: 'hop1' } });
  prisma.episodeSoins.findFirst.mockResolvedValue(EPISODE);
  prisma.consultation.findFirst.mockResolvedValue(null);
  prisma.consultation.create.mockResolvedValue({ id: 'c1' });
  prisma.consultation.findUniqueOrThrow.mockResolvedValue({ id: 'c1', statut: 'EN_COURS' });
  prisma.factureVisite.findUnique.mockResolvedValue(facture());
  prisma.$transaction.mockImplementation(async (ops: unknown) => (Array.isArray(ops) ? Promise.all(ops) : undefined));
});

async function refus(): Promise<AppError> {
  const e = await ouvrirConsultationDeLEpisode(MEDECIN, 'e1').catch((err: unknown) => err);
  expect(e).toBeInstanceOf(AppError);
  return e as AppError;
}

describe('ticket impaye : le medecin n ouvre pas la consultation', () => {
  it('refuse en 409, avec un code que l ecran reconnait et le reste a payer', async () => {
    const e = await refus();
    expect(e.statusCode).toBe(409);
    expect(e.details).toEqual({ code: 'PAIEMENT_AVANT_CONSULTATION', resteGnf: 50000 });
    expect(e.message).toMatch(/50.000 GNF/);
    expect(prisma.consultation.create).not.toHaveBeenCalled();
  });

  it('laisse passer quand le ticket est paye', async () => {
    prisma.factureVisite.findUnique.mockResolvedValue(facture({ payeGnf: 50000 }));
    await ouvrirConsultationDeLEpisode(MEDECIN, 'e1');
    expect(prisma.consultation.create).toHaveBeenCalled();
  });

  it('laisse passer quand l etablissement fait payer apres la consultation', async () => {
    regles.paiementAvantConsultation = false;
    await ouvrirConsultationDeLEpisode(MEDECIN, 'e1');
    expect(prisma.consultation.create).toHaveBeenCalled();
  });

  it('laisse passer quand aucun ticket n a ete facture a l admission', async () => {
    prisma.factureVisite.findUnique.mockResolvedValue(null);
    await ouvrirConsultationDeLEpisode(MEDECIN, 'e1');
    prisma.factureVisite.findUnique.mockResolvedValue(facture({ categories: ['EXAMEN'] }));
    await ouvrirConsultationDeLEpisode(MEDECIN, 'e1');
    expect(prisma.consultation.create).toHaveBeenCalledTimes(2);
  });

  it('reprend toujours une consultation deja ouverte', async () => {
    prisma.consultation.findFirst.mockResolvedValue({ id: 'c0' });
    await ouvrirConsultationDeLEpisode(MEDECIN, 'e1');
    expect(prisma.consultation.findUniqueOrThrow).toHaveBeenCalled();
  });
});

describe('les portes ouvertes', () => {
  it('une admission en urgence n est jamais bloquee', async () => {
    prisma.factureVisite.findUnique.mockResolvedValue(facture({ categories: ['CONSULTATION', 'URGENCE'] }));
    await ouvrirConsultationDeLEpisode(MEDECIN, 'e1');
    expect(prisma.consultation.create).toHaveBeenCalled();
  });

  it('une dispense deja notee par l accueil laisse passer', async () => {
    prisma.episodeSoins.findFirst.mockResolvedValue({ ...EPISODE, dispensePaiementMotif: 'PERSONNE_AGEE' });
    await ouvrirConsultationDeLEpisode(MEDECIN, 'e1');
    expect(prisma.consultation.create).toHaveBeenCalled();
    expect(prisma.factureVisite.findUnique).not.toHaveBeenCalled();
  });

  it('le medecin consulte quand meme en disant pourquoi : la dispense est notee et journalisee', async () => {
    await ouvrirConsultationDeLEpisode(MEDECIN, 'e1', { dispensePaiement: { motif: 'URGENCE', detail: 'accident de moto' } });
    expect(prisma.consultation.create).toHaveBeenCalled();
    expect(prisma.episodeSoins.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'e1' },
      data: expect.objectContaining({ dispensePaiementMotif: 'URGENCE', dispensePaiementDetail: 'accident de moto', idDispensePaiementPar: 'u-med' }),
    }));
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'PAIEMENT_PREALABLE_DISPENSE', idRessource: 'e1', idUtilisateur: 'u-med',
        metadonnees: expect.objectContaining({ motif: 'URGENCE', resteGnf: 50000, role: 'MEDECIN' }),
      }),
    });
  });

  it('« autre » ne passe pas sans explication', async () => {
    await expect(ouvrirConsultationDeLEpisode(MEDECIN, 'e1', { dispensePaiement: { motif: 'AUTRE' } }))
      .rejects.toBeInstanceOf(ValidationError);
    expect(prisma.consultation.create).not.toHaveBeenCalled();
  });
});

describe('la dispense a l admission', () => {
  it('est reservee a l accueil et a l administrateur', async () => {
    prisma.patientProfile.findUnique.mockResolvedValue({ id: 'p1', utilisateur: { id: 'u-p', telephone: '620', prenom: 'Awa' } });
    prisma.episodeSoins.findFirst.mockResolvedValue(null);
    await expect(creerEpisode(MEDECIN, { idPatient: 'p1', motif: 'douleurs', dispensePaiement: { motif: 'ENFANT' } }))
      .rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });
});
