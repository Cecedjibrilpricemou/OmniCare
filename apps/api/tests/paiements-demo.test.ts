// Les paiements en mode demo (2026-12-30).
//
// Le super admin allume l'interrupteur « Paiements en mode demo » pour tester
// sans debiter personne. Ce fichier tient :
//   - le reglage est eteint par defaut, et s'allume par les parametres ;
//   - chaque bascule laisse une trace dans le journal d'audit ;
//   - en demo, Chap Chap Pay n'est jamais appele, meme sans cles ;
//   - l'operation demo se reconnait (`demo:`, reference `DEMO-`) et se relit
//     payee, sans reseau ;
//   - le paiement d'une consultation est confirme tout de suite.
import { updateParametresSystemeSchema } from '../src/validators/api.schemas';
import { estReferenceDemo } from '../src/utils/reference-demo.util';

jest.mock('../src/config/prisma', () => {
  // La vue des parametres dit si des adresses ou des montants sont deja
  // enregistres : ici, aucun.
  const vide = () => ({ findFirst: jest.fn(async () => null) });
  return {
    prisma: {
      parametresSysteme: { findUnique: jest.fn(), upsert: jest.fn() },
      journalAudit: { create: jest.fn() },
      consultation: { findUnique: jest.fn(), findFirst: jest.fn(async () => null) },
      facture: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), create: jest.fn(), update: jest.fn(), findFirst: jest.fn(async () => null) },
      texteSite: { findMany: jest.fn(async () => []) },
      lieuGeo: vide(), structureSante: vide(), patientProfile: vide(), livreurProfile: vide(), commande: vide(),
      course: vide(), alerteEpidemique: vide(), venteComptoir: vide(), lotStock: vide(), contratAssurance: vide(),
      medicament: vide(), examen: vide(), plateauTechnique: vide(),
    },
  };
});
jest.mock('../src/config/redis', () => ({ getRedis: () => null }));
jest.mock('../src/utils/relais-turn.util', () => ({ relaisDisponible: jest.fn(() => false) }));
jest.mock('../src/services/payment-provider.service', () => ({ initierPaiementSimule: jest.fn(async () => ({ referenceOperateur: 'SIM-1' })) }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const { initierPaiementSimule } = jest.requireMock('../src/services/payment-provider.service') as { initierPaiementSimule: M };

import * as chapchap from '../src/services/chapchap.service';
import { PARAMETRES_PAR_DEFAUT, modifierParametres } from '../src/services/parametres.service';
import { paiementsDemoActifs } from '../src/services/paiement-demo.service';
import { initierPaiement, ouvrirPaiementMobile, verifierStatutPaiement } from '../src/services/paiement.service';

const ENV = { ...process.env };
let fetchEspion: jest.SpyInstance;

function demo(actif: boolean) {
  prisma.parametresSysteme.findUnique.mockResolvedValue({ valeurs: { facturation: { paiementOrangeMoney: true, paiementMomo: true, modeDemo: actif } } });
}

beforeEach(() => {
  jest.clearAllMocks();
  // Aucune cle : en demo, rien ne doit en avoir besoin.
  delete process.env['CHAPCHAP_API_KEY'];
  delete process.env['CHAPCHAP_AGENT_CODE'];
  fetchEspion = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('aucun appel reseau attendu'));
  prisma.parametresSysteme.upsert.mockImplementation(async ({ create }: { create: { valeurs: unknown } }) => ({ ...create, modifieLe: new Date(), idModifiePar: 'admin-1' }));
  demo(false);
});

afterEach(() => {
  fetchEspion.mockRestore();
  process.env = { ...ENV };
});

describe('le reglage', () => {
  it('est eteint par defaut', async () => {
    expect(PARAMETRES_PAR_DEFAUT.facturation.modeDemo).toBe(false);
    prisma.parametresSysteme.findUnique.mockResolvedValue(null);
    expect(await paiementsDemoActifs()).toBe(false);
  });

  it('s allume par les parametres', async () => {
    demo(true);
    expect(await paiementsDemoActifs()).toBe(true);
  });

  it('se lit eteint si les parametres sont illisibles : on ne rend jamais un paiement gratuit par accident', async () => {
    prisma.parametresSysteme.findUnique.mockRejectedValue(new Error('base injoignable'));
    expect(await paiementsDemoActifs()).toBe(false);
  });

  it('le schema accepte l interrupteur, et seulement un booleen', () => {
    expect(updateParametresSystemeSchema.safeParse({ facturation: { modeDemo: true } }).success).toBe(true);
    expect(updateParametresSystemeSchema.safeParse({ facturation: { modeDemo: 'oui' } }).success).toBe(false);
  });

  it('chaque bascule est journalisee, avec son auteur', async () => {
    await modifierParametres('admin-1', { facturation: { modeDemo: true } });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'PAIEMENTS_DEMO_ACTIVES', ressource: 'parametres_systeme', idUtilisateur: 'admin-1',
      metadonnees: { avant: false, apres: true },
    }) });

    demo(true);
    prisma.journalAudit.create.mockClear();
    await modifierParametres('admin-1', { facturation: { modeDemo: false } });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'PAIEMENTS_DEMO_DESACTIVES' }) });
  });

  it('rien n est journalise quand l interrupteur ne bouge pas', async () => {
    await modifierParametres('admin-1', { facturation: { paiementMomo: false } });
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });
});

describe('l operation demo', () => {
  it('est payee d emblee, avec une reference DEMO-', () => {
    const op = chapchap.operationDemo(200000, 'MTN_MOMO', 'FVI-e-1');
    expect(op.operationId.startsWith(chapchap.PREFIXE_DEMO)).toBe(true);
    expect(op).toMatchObject({ montantGnf: 200000, orderId: 'FVI-e-1', statut: 'success', moyenPaiement: 'mtn_momo', urlPaiement: '' });
    expect(op.referenceTransaction).toMatch(/^DEMO-[A-Z0-9]{12}$/);
    expect(chapchap.estOperationDemo(op.operationId)).toBe(true);
    expect(chapchap.estOperationDemo('pull:abc')).toBe(false);
    expect(chapchap.estOperationDemo(null)).toBe(false);
  });

  it('sa reference est reconnue par les recus, pas celle d un vrai paiement', () => {
    expect(estReferenceDemo(chapchap.operationDemo(5000, 'ORANGE_MONEY').referenceTransaction)).toBe(true);
    expect(estReferenceDemo('OM-778899')).toBe(false);
    expect(estReferenceDemo(null)).toBe(false);
  });

  it('deux operations demo ne se confondent pas', () => {
    expect(chapchap.operationDemo(5000, 'ORANGE_MONEY').operationId).not.toBe(chapchap.operationDemo(5000, 'ORANGE_MONEY').operationId);
  });

  it('se relit payee, sans appel reseau, meme une fois le mode eteint', async () => {
    const op = chapchap.operationDemo(5000, 'ORANGE_MONEY');
    const relue = await chapchap.relireOperation(op.operationId);
    expect(relue).toMatchObject({ operationId: op.operationId, statut: 'success', referenceTransaction: op.referenceTransaction });
    expect(fetchEspion).not.toHaveBeenCalled();
  });
});

describe('ouvrir un paiement mobile', () => {
  const DTO = { montantGnf: 200000, modePaiement: 'MTN_MOMO', numero: '660000001', nomClient: 'Awa Diallo', orderId: 'FVI-e-1', description: 'Facture de visite' };

  it('en demo, ne touche pas Chap Chap Pay', async () => {
    demo(true);
    const op = await ouvrirPaiementMobile(DTO);
    expect(op.statut).toBe('success');
    expect(chapchap.estOperationDemo(op.operationId)).toBe(true);
    expect(fetchEspion).not.toHaveBeenCalled();
  });

  it('hors demo, passe par la passerelle comme avant', async () => {
    await expect(ouvrirPaiementMobile(DTO)).rejects.toThrow(/non configuree/i);
  });
});

describe('payer une consultation en demo', () => {
  const CONSULTATION = { id: 'c-1', tarifGnf: 50000, creeLe: new Date('2026-12-30T09:00:00Z'), patient: { id: 'p-1', idUtilisateur: 'u-1' }, facture: null };
  const FACTURE = { id: 'f-1', statut: 'EN_ATTENTE', idCommande: null, patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo', telephone: '620000001' } } };

  beforeEach(() => {
    prisma.consultation.findUnique.mockResolvedValue(CONSULTATION);
    prisma.facture.create.mockResolvedValue(FACTURE);
    prisma.facture.update.mockResolvedValue(FACTURE);
    prisma.facture.findUnique.mockResolvedValue({ id: 'f-1', statut: 'EN_ATTENTE', statutOperateur: null, idCommande: null });
    prisma.facture.findUniqueOrThrow.mockResolvedValue({ ...FACTURE, statut: 'PAYEE' });
  });

  it('la facture est payee tout de suite, sans passerelle ni simulation', async () => {
    demo(true);
    const f = await initierPaiement('u-1', { idConsultation: 'c-1', montantGnf: 50000, modePaiement: 'MTN_MOMO', numeroOperateur: '660000001' } as never);
    expect(f.statut).toBe('PAYEE');
    expect(initierPaiementSimule).not.toHaveBeenCalled();
    expect(fetchEspion).not.toHaveBeenCalled();
    const paye = prisma.facture.update.mock.calls.map((c) => c[0].data).find((d) => d.statut === 'PAYEE');
    expect(paye).toMatchObject({ statut: 'PAYEE', statutOperateur: 'success' });
    expect(paye.referenceOperateur).toMatch(/^DEMO-/);
  });

  it('une facture demo se relit payee meme passerelle absente', async () => {
    const op = chapchap.operationDemo(50000, 'MTN_MOMO');
    prisma.facture.findUnique
      .mockResolvedValueOnce({ ...FACTURE, statut: 'EN_ATTENTE', statutOperateur: 'new', idOperation: op.operationId, referenceOperateur: op.operationId, consultation: null, patient: { idUtilisateur: 'u-1', utilisateur: { prenom: 'Awa', nom: 'Diallo' } } })
      .mockResolvedValueOnce({ id: 'f-1', statut: 'EN_ATTENTE', statutOperateur: 'new', idCommande: null });
    await verifierStatutPaiement('u-1', 'f-1');
    expect(prisma.facture.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ statut: 'PAYEE' }) }));
  });
});
