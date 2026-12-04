// L'argent des cliniques, lot 7c : la caution et le rendu du trop-percu (2026-12-06).
//
// Ce que ce fichier tient :
//   - la caution se demande tant que le patient attend son lit ou l'occupe ;
//     avec l'accord de l'assureur pour les nuits, il n'en verse que sa part ;
//   - elle s'encaisse en avance, au-dela de ce qui est deja facture, mais pas
//     au-dela de la caution demandee ;
//   - l'hospitalisation finie, le trop-percu se rend en especes, de la caisse
//     ouverte, au montant calcule ; le tiroir en tient compte a la cloture.
jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    sessionCaisse: { findFirst: jest.fn(), findUniqueOrThrow: jest.fn(), updateMany: jest.fn() },
    factureVisite: { findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    encaissementVisite: { create: jest.fn(), groupBy: jest.fn(), aggregate: jest.fn(), count: jest.fn() },
    renduVisite: { create: jest.fn(), aggregate: jest.fn(), findFirst: jest.fn() },
    reglesCaisse: { findUnique: jest.fn() },
    sejour: { findMany: jest.fn(async () => []) },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async (p: string) => `${p}-2026-000001`) }));
jest.mock('../src/services/document-emetteur.service', () => ({ identiteDocument: jest.fn(async () => ({ nom: 'Clinique AKO', logoUrl: '', telephone: '', emailContact: '', copyright: '' })) }));

import { ConflictError, ValidationError } from '../src/utils/app-error';
import { cautionDue, etatCaution, tropPercu } from '../src/services/part-assureur';
import { cloturerCaisse, encaisser, facturesARendre, facturesAEncaisser, rendreTropPercu } from '../src/services/caisse-clinique.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };

const CAISSIER = { userId: 'u-cai', role: 'CAISSIER' } as never;
const SEJOUR = { statut: 'EN_COURS', cautionDemandeeGnf: 500000, accordAssureurNumero: null };
/** La facture lue pour encaisser ou rendre. */
let facture: Record<string, unknown>;
const VUE = {
  id: 'fv-1', numero: 'FV-1', statut: 'OUVERTE', totalGnf: 0, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 0, creeLe: new Date(), motifRemise: null,
  lignes: [], episode: { numero: 'EP-1', sejour: SEJOUR }, patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo' } }, encaissements: [], rendus: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
  prisma.utilisateur.findMany.mockResolvedValue([]);
  prisma.sessionCaisse.findFirst.mockResolvedValue({ id: 'sc-1' });
  prisma.sessionCaisse.findUniqueOrThrow.mockResolvedValue({ montantOuvertureGnf: 50000 });
  prisma.reglesCaisse.findUnique.mockResolvedValue({ paiementAvantConsultation: true, modesAcceptes: ['ESPECES'], plafondRemisePourcent: 0, cautionHospitalisationGnf: 500000 });
  facture = {
    statut: 'OUVERTE', totalGnf: 0, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 0, tauxAssurancePourcent: null, assureur: null,
    episode: { sejour: SEJOUR }, encaissements: [],
  };
  prisma.factureVisite.findFirst.mockImplementation(async ({ select }: { select: Record<string, unknown> }) => (select['rendus'] ? VUE : facture));
  prisma.factureVisite.updateMany.mockResolvedValue({ count: 1 });
  prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: null } });
  prisma.encaissementVisite.count.mockResolvedValue(0);
  prisma.encaissementVisite.groupBy.mockResolvedValue([]);
  prisma.renduVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: null } });
});

describe('la caution due', () => {
  it('entiere sans accord de l assureur ; sa part avec ; entiere si l assureur exclut les nuits', () => {
    expect(cautionDue(500000, { tauxPourcent: 80, exclues: [], accord: false })).toBe(500000);
    expect(cautionDue(500000, { tauxPourcent: 80, exclues: [], accord: true })).toBe(100000);
    expect(cautionDue(500000, { tauxPourcent: 80, exclues: ['HOSPITALISATION'], accord: true })).toBe(500000);
    expect(cautionDue(0, { tauxPourcent: null, exclues: [], accord: false })).toBe(0);
  });

  it('ne se demande plus a la decision de sortie', () => {
    expect(etatCaution(null, SEJOUR, 200000)).toEqual({ demandeeGnf: 500000, verseeGnf: 200000, restanteGnf: 300000 });
    expect(etatCaution(null, { ...SEJOUR, statut: 'SORTIE_DECIDEE' }, 0)).toBeNull();
    expect(etatCaution(null, { ...SEJOUR, cautionDemandeeGnf: 0 }, 0)).toBeNull();
  });

  it('le trop-percu : ce qui depasse la part du patient', () => {
    expect(tropPercu({ totalGnf: 300000, remiseGnf: 0, payeGnf: 500000, partAssureurGnf: 0 })).toBe(200000);
    expect(tropPercu({ totalGnf: 300000, remiseGnf: 0, payeGnf: 100000, partAssureurGnf: 0 })).toBe(0);
    expect(tropPercu({ totalGnf: 300000, remiseGnf: 0, payeGnf: 100000, partAssureurGnf: 240000 })).toBe(40000);
  });
});

describe('verser la caution', () => {
  it('une avance au-dela du facture, jusqu a la caution demandee', async () => {
    await encaisser(CAISSIER, 'fv-1', { montantGnf: 500000, modePaiement: 'ESPECES', caution: true });
    expect(prisma.encaissementVisite.create).toHaveBeenCalledWith({ data: expect.objectContaining({ montantGnf: 500000, estCaution: true }) });
    expect(prisma.factureVisite.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { payeGnf: { increment: 500000 } } }));
  });

  it('pas plus que ce qui reste de caution', async () => {
    facture['encaissements'] = [{ montantGnf: 300000 }];
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 300000, modePaiement: 'ESPECES', caution: true })).rejects.toThrow(/200000 GNF de caution/);
  });

  it('sans caution demandee, pas d avance', async () => {
    facture['episode'] = { sejour: { ...SEJOUR, statut: 'SORTIE_DECIDEE' } };
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 1000, modePaiement: 'ESPECES', caution: true })).rejects.toBeInstanceOf(ConflictError);
    // Un paiement ordinaire reste borne par ce qui est facture.
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 1000, modePaiement: 'ESPECES' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('la caisse voit la caution a verser, meme sur une facture encore vide', async () => {
    prisma.factureVisite.findMany.mockResolvedValue([{
      id: 'fv-1', numero: 'FV-1', totalGnf: 0, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 0, creeLe: new Date(), tauxAssurancePourcent: null, assureur: null,
      episode: { numero: 'EP-1', sejour: SEJOUR }, patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo' } }, encaissements: [],
    }]);
    const liste = await facturesAEncaisser(CAISSIER);
    expect(liste[0]).toMatchObject({ resteGnf: 0, cautionRestanteGnf: 500000 });
  });
});

describe('rendre le trop-percu', () => {
  beforeEach(() => {
    facture = { statut: 'OUVERTE', totalGnf: 300000, remiseGnf: 0, payeGnf: 500000, partAssureurGnf: 0, episode: { sejour: { statut: 'TERMINE' } } };
    prisma.encaissementVisite.aggregate.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      ({ _sum: { montantGnf: where['modePaiement'] === 'ESPECES' ? 500000 : null } }));
  });

  it('en especes, au montant calcule ; le paye de la facture baisse d autant', async () => {
    await rendreTropPercu(CAISSIER, 'fv-1');
    expect(prisma.factureVisite.updateMany).toHaveBeenCalledWith({
      where: { id: 'fv-1', payeGnf: 500000, remiseGnf: 0, totalGnf: 300000, partAssureurGnf: 0 }, data: { payeGnf: { decrement: 200000 } },
    });
    expect(prisma.renduVisite.create).toHaveBeenCalledWith({ data: {
      numero: 'RD-2026-000001', idFacture: 'fv-1', idSession: 'sc-1', idStructure: 'cl-1', montantGnf: 200000, idCaissier: 'u-cai',
    } });
  });

  it('pas tant que le patient est hospitalise : c est son avance', async () => {
    facture['episode'] = { sejour: { statut: 'SORTIE_DECIDEE' } };
    await expect(rendreTropPercu(CAISSIER, 'fv-1')).rejects.toThrow(/encore hospitalise/);
    expect(prisma.renduVisite.create).not.toHaveBeenCalled();
  });

  it('pas sans les especes dans le tiroir ; pas sans trop-percu', async () => {
    prisma.encaissementVisite.aggregate.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
      ({ _sum: { montantGnf: where['modePaiement'] === 'ESPECES' ? 100000 : null } }));
    await expect(rendreTropPercu(CAISSIER, 'fv-1')).rejects.toThrow(/150000 GNF en especes/);
    facture['payeGnf'] = 300000;
    await expect(rendreTropPercu(CAISSIER, 'fv-1')).rejects.toThrow(/Rien a rendre/);
    expect(prisma.renduVisite.create).not.toHaveBeenCalled();
  });

  it('pas sans caisse ouverte', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValueOnce(null);
    await expect(rendreTropPercu(CAISSIER, 'fv-1')).rejects.toThrow(/Ouvrez votre caisse/);
  });

  it('la liste a rendre : les hospitalisations finies dont le patient a trop paye', async () => {
    prisma.factureVisite.findMany.mockResolvedValue([
      { id: 'fv-1', numero: 'FV-1', totalGnf: 300000, remiseGnf: 0, payeGnf: 500000, partAssureurGnf: 0, episode: { numero: 'EP-1', sejour: { sortieLe: new Date('2026-12-06T10:00:00Z'), annuleLe: null } }, patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo' } } },
      { id: 'fv-2', numero: 'FV-2', totalGnf: 300000, remiseGnf: 0, payeGnf: 300000, partAssureurGnf: 0, episode: { numero: 'EP-2', sejour: { sortieLe: new Date(), annuleLe: null } }, patient: { utilisateur: { prenom: 'Moussa', nom: 'Camara' } } },
    ]);
    const liste = await facturesARendre(CAISSIER);
    expect(liste).toEqual([{ id: 'fv-1', numero: 'FV-1', numeroVisite: 'EP-1', patient: { prenom: 'Awa', nom: 'Diallo' }, aRendreGnf: 200000, sortieLe: '2026-12-06T10:00:00.000Z' }]);
  });
});

describe('la cloture', () => {
  it('les especes rendues sortent du tiroir', async () => {
    prisma.sessionCaisse.findUniqueOrThrow.mockResolvedValue({ id: 'sc-1', statut: 'CLOTUREE', montantOuvertureGnf: 50000, ouverteLe: new Date(), clotureeLe: new Date(), montantCompteGnf: 350000, ecartGnf: 0, motifEcart: null });
    prisma.encaissementVisite.groupBy.mockResolvedValue([{ modePaiement: 'ESPECES', _sum: { montantGnf: 500000 } }]);
    prisma.renduVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: 200000 } });
    prisma.sessionCaisse.updateMany.mockResolvedValue({ count: 1 });
    await cloturerCaisse(CAISSIER, { montantCompteGnf: 350000 });
    expect(prisma.sessionCaisse.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ montantTheoriqueGnf: 350000, ecartGnf: 0 }) }));
  });
});
