// L'argent des cliniques, lot 5a : la carte d'assurance a la caisse (2026-12-03).
//
// Ce que ce fichier tient :
//   - la carte acceptee fige ses conditions sur la facture, puis la part de
//     l'assureur se calcule ;
//   - jamais si le patient a deja paye plus que sa nouvelle part ;
//   - la carte retiree, le patient redoit tout ;
//   - une remise ne depasse jamais ce que le patient doit, assureur deduit ;
//   - on n'encaisse que la part du patient.
import { ConflictError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    sessionCaisse: { findFirst: jest.fn() },
    factureVisite: { findFirst: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    encaissementVisite: { aggregate: jest.fn(), create: jest.fn() },
    exclusionActeAssureur: { findMany: jest.fn() },
    reglesCaisse: { findUnique: jest.fn() },
    sejour: { findMany: jest.fn(async () => []) },
    renduVisite: { aggregate: jest.fn(async () => ({ _sum: { montantGnf: 0 }, _count: { _all: 0 } })) },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/assurance.service', () => ({ couverturePourFacture: jest.fn() }));
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'RC-2026-000001') }));
jest.mock('../src/services/document-emetteur.service', () => ({ identiteDocument: jest.fn() }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };
const { couverturePourFacture } = jest.requireMock('../src/services/assurance.service') as { couverturePourFacture: M };

import { accorderRemise, appliquerAssurance, encaisser, retirerAssurance } from '../src/services/caisse-clinique.service';

const CAISSIER = { userId: 'u-cai', role: 'CAISSIER' } as never;
const COUVERTURE = {
  idAssureur: 'as-1', idContratAssurance: 'ct-1', idAdhesionAssurance: null, numeroAssure: 'NSIA-001',
  tauxPourcent: 80, franchiseGnf: 0, plafondRestantGnf: null, idControle: 'ce-1',
};
const VUE = {
  id: 'fv-1', numero: 'FV-1', statut: 'OUVERTE', totalGnf: 100000, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 80000, creeLe: new Date(), motifRemise: null,
  numeroAssure: 'NSIA-001', tauxAssurancePourcent: 80, franchiseAssuranceGnf: 0, plafondAssuranceRestantGnf: null,
  assureur: { nom: 'NSIA', exclusionsActes: [] },
  lignes: [], episode: { numero: 'EP-1' }, patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo' } }, encaissements: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
  prisma.utilisateur.findMany.mockResolvedValue([]);
  prisma.sessionCaisse.findFirst.mockResolvedValue({ id: 'sc-1' });
  prisma.reglesCaisse.findUnique.mockResolvedValue({ paiementAvantConsultation: true, modesAcceptes: ['ESPECES'], plafondRemisePourcent: 100 });
  prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: null } });
  prisma.exclusionActeAssureur.findMany.mockResolvedValue([]);
  prisma.factureVisite.updateMany.mockResolvedValue({ count: 1 });
  couverturePourFacture.mockResolvedValue(COUVERTURE);
});

describe('appliquer la carte', () => {
  beforeEach(() => {
    prisma.factureVisite.findFirst.mockImplementation(async ({ select }: { select: Record<string, unknown> }) =>
      (select['encaissements'] ? VUE : { id: 'fv-1', statut: 'OUVERTE', idPatient: 'p-1' }));
    // Le recalcul lit la facture avec ses conditions figees.
    prisma.factureVisite.findUnique.mockResolvedValue({
      totalGnf: 100000, remiseGnf: 0, partAssureurGnf: 0, idAssureur: 'as-1', tauxAssurancePourcent: 80,
      franchiseAssuranceGnf: 0, plafondAssuranceRestantGnf: null, lignes: [{ categorie: 'CONSULTATION', montantGnf: 100000 }],
    });
  });

  it('fige les conditions de la carte, puis calcule la part de l assureur', async () => {
    prisma.factureVisite.findUniqueOrThrow.mockResolvedValue({ totalGnf: 100000, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 80000 });
    const vue = await appliquerAssurance(CAISSIER, 'fv-1', { jetonCarte: 'I'.repeat(43), photoComparee: true });
    expect(couverturePourFacture).toHaveBeenCalledWith(CAISSIER, 'I'.repeat(43), { id: 'fv-1', idStructure: 'cl-1', idPatient: 'p-1' }, true);
    expect(prisma.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: expect.objectContaining({
      idAssureur: 'as-1', tauxAssurancePourcent: 80, numeroAssure: 'NSIA-001', idControleEligibilite: 'ce-1', idAssuranceAppliqueePar: 'u-cai',
    }) });
    expect(prisma.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: { partAssureurGnf: 80000 } });
    expect(vue.resteGnf).toBe(20000);
    expect(vue.assurance).toEqual({ assureur: 'NSIA', numeroAssure: 'NSIA-001', tauxPourcent: 80, categoriesExclues: [], notes: [] });
  });

  it('refuse si le patient a deja paye plus que sa nouvelle part', async () => {
    prisma.factureVisite.findUniqueOrThrow.mockResolvedValue({ totalGnf: 100000, remiseGnf: 0, payeGnf: 50000, partAssureurGnf: 80000 });
    await expect(appliquerAssurance(CAISSIER, 'fv-1', { jetonCarte: 'I'.repeat(43) })).rejects.toThrow(/deja paye plus que sa part/);
  });

  it('une facture close ne prend plus de carte', async () => {
    prisma.factureVisite.findFirst.mockResolvedValue({ id: 'fv-1', statut: 'CLOTUREE', idPatient: 'p-1' });
    await expect(appliquerAssurance(CAISSIER, 'fv-1', { jetonCarte: 'I'.repeat(43) })).rejects.toBeInstanceOf(ConflictError);
    expect(couverturePourFacture).not.toHaveBeenCalled();
  });
});

describe('retirer la carte', () => {
  it('le patient redoit tout', async () => {
    prisma.factureVisite.findFirst.mockImplementation(async ({ select }: { select: Record<string, unknown> }) =>
      (select['encaissements'] ? { ...VUE, partAssureurGnf: 0, assureur: null, tauxAssurancePourcent: null } : { statut: 'OUVERTE', idAssureur: 'as-1' }));
    const vue = await retirerAssurance(CAISSIER, 'fv-1');
    expect(prisma.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: expect.objectContaining({ partAssureurGnf: 0, idAssureur: null, tauxAssurancePourcent: null }) });
    expect(vue.resteGnf).toBe(100000);
    expect(vue.assurance).toBeNull();
  });
});

describe('avec une carte, la caisse ne prend que la part du patient', () => {
  it('on n encaisse pas la part de l assureur', async () => {
    prisma.factureVisite.findFirst.mockImplementation(async ({ select }: { select: Record<string, unknown> }) =>
      (select['encaissements'] ? VUE : { statut: 'OUVERTE', totalGnf: 100000, remiseGnf: 0, payeGnf: 0, partAssureurGnf: 80000 }));
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 30000, modePaiement: 'ESPECES' })).rejects.toThrow(/ne reste que 20000/);
    await encaisser(CAISSIER, 'fv-1', { montantGnf: 20000, modePaiement: 'ESPECES' });
    expect(prisma.factureVisite.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ partAssureurGnf: 80000 }),
    }));
  });

  it('une remise ne depasse pas ce que doit le patient', async () => {
    prisma.factureVisite.findFirst.mockImplementation(async ({ select }: { select: Record<string, unknown> }) => (select['encaissements'] ? VUE : {
      statut: 'OUVERTE', totalGnf: 100000, payeGnf: 0, idAssureur: 'as-1', tauxAssurancePourcent: 80, franchiseAssuranceGnf: 0,
      plafondAssuranceRestantGnf: null, lignes: [{ categorie: 'CONSULTATION', montantGnf: 100000 }], assureur: { exclusionsActes: [] },
    }));
    prisma.factureVisite.findUnique.mockResolvedValue(null);
    await expect(accorderRemise(CAISSIER, 'fv-1', { montantGnf: 25000, motif: 'geste' })).rejects.toBeInstanceOf(ValidationError);
    await accorderRemise(CAISSIER, 'fv-1', { montantGnf: 20000, motif: 'geste' });
    expect(prisma.factureVisite.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ remiseGnf: 20000 }) }));
  });
});
