// L'argent des cliniques, lot 3 : la caisse (2026-12-02).
//
// Ce que ce fichier tient :
//   - seuls le caissier et l'accueil encaissent ; jamais sans caisse ouverte ;
//   - un mode non accepte est refuse ; le mobile money exige sa reference ;
//   - on n'encaisse jamais plus que le reste a payer ;
//   - une remise au-dela du plafond exige l'accord de l'administrateur ;
//   - une annulation exige toujours cet accord, et jamais dans une caisse fermee ;
//   - la cloture compte les especes ; un ecart se justifie.
import { ConflictError, ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    sessionCaisse: { findFirst: jest.fn(), create: jest.fn(), findUniqueOrThrow: jest.fn(), updateMany: jest.fn() },
    factureVisite: { findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
    encaissementVisite: { create: jest.fn(), groupBy: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn(), update: jest.fn(), aggregate: jest.fn(), count: jest.fn() },
    reglesCaisse: { findUnique: jest.fn() },
    sejour: { findMany: jest.fn(async () => []) },
    renduVisite: { aggregate: jest.fn(async () => ({ _sum: { montantGnf: 0 }, _count: { _all: 0 } })) },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'RC-2026-000001') }));
jest.mock('../src/utils/password.utils', () => ({ verifyPassword: jest.fn(async (mdp: string) => mdp === 'bon-mot-de-passe') }));
jest.mock('../src/services/document-emetteur.service', () => ({ identiteDocument: jest.fn(async () => ({ nom: 'Clinique AKO', logoUrl: '', telephone: '', emailContact: '', copyright: '' })) }));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };

import { accorderRemise, annulerEncaissement, cloturerCaisse, encaisser, facturesAEncaisser, ouvrirCaisse } from '../src/services/caisse-clinique.service';

const CAISSIER = { userId: 'u-cai', role: 'CAISSIER' } as never;
const MEDECIN = { userId: 'u-med', role: 'MEDECIN' } as never;
const ADMIN = { id: 'u-adm', idStructure: 'cl-1', role: 'ADMIN_STRUCTURE', estActif: true, motDePasseHash: 'h' };
const FACTURE = { statut: 'OUVERTE', totalGnf: 100000, remiseGnf: 0, payeGnf: 0 };
const VUE_FACTURE = {
  id: 'fv-1', numero: 'FV-2026-000001', statut: 'OUVERTE', totalGnf: 100000, remiseGnf: 0, payeGnf: 0, creeLe: new Date(), motifRemise: null,
  lignes: [], episode: { numero: 'EP-1' }, patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo' } }, encaissements: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockImplementation(async ({ where }: { where: { id?: string; telephone?: string } }) =>
    (where.telephone ? (where.telephone === '620000001' ? ADMIN : null) : { idStructure: 'cl-1', structure: { type: 'CLINIQUE' } }));
  prisma.utilisateur.findMany.mockResolvedValue([]);
  prisma.sessionCaisse.findFirst.mockResolvedValue({ id: 'sc-1' });
  prisma.reglesCaisse.findUnique.mockResolvedValue({ paiementAvantConsultation: true, modesAcceptes: ['ESPECES', 'ORANGE_MONEY'], plafondRemisePourcent: 10 });
  prisma.factureVisite.findFirst.mockImplementation(async ({ select }: { select: Record<string, unknown> }) => (select['encaissements'] ? VUE_FACTURE : FACTURE));
  prisma.factureVisite.updateMany.mockResolvedValue({ count: 1 });
  prisma.encaissementVisite.updateMany.mockResolvedValue({ count: 1 });
  prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: null } });
  prisma.encaissementVisite.count.mockResolvedValue(0);
});

describe('qui tient la caisse', () => {
  it('pas le medecin', async () => {
    await expect(ouvrirCaisse(MEDECIN, { montantOuvertureGnf: 0 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(encaisser(MEDECIN, 'fv-1', { montantGnf: 1000, modePaiement: 'ESPECES' })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('une seule caisse ouverte par caissier', async () => {
    await expect(ouvrirCaisse(CAISSIER, { montantOuvertureGnf: 50000 })).rejects.toBeInstanceOf(ConflictError);
  });

  it('a la clinique, ni le laborantin ni l administrateur n encaissent', async () => {
    for (const role of ['TECHNICIEN_LABO', 'ADMIN_STRUCTURE']) {
      await expect(encaisser({ userId: 'u-x', role } as never, 'fv-1', { montantGnf: 1000, modePaiement: 'ESPECES' })).rejects.toBeInstanceOf(ForbiddenError);
    }
  });

  // 2026-12-16 : le laboratoire autonome a sa caisse.
  it('au laboratoire autonome : son caissier, ses laborantins et son directeur ; pas un accueil', async () => {
    prisma.utilisateur.findUnique.mockImplementation(async ({ where }: { where: { telephone?: string } }) =>
      (where.telephone ? null : { idStructure: 'labo-1', structure: { type: 'LABORATOIRE' } }));
    for (const role of ['CAISSIER', 'TECHNICIEN_LABO', 'ADMIN_STRUCTURE']) {
      prisma.factureVisite.updateMany.mockClear();
      await encaisser({ userId: 'u-x', role } as never, 'fv-1', { montantGnf: 100000, modePaiement: 'ESPECES' });
      expect(prisma.factureVisite.updateMany).toHaveBeenCalled();
    }
    await expect(encaisser({ userId: 'u-x', role: 'AGENT_ACCUEIL' } as never, 'fv-1', { montantGnf: 1000, modePaiement: 'ESPECES' })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('encaisser', () => {
  it('en especes : la facture est payee, un recu numerote est cree dans la caisse ouverte', async () => {
    await encaisser(CAISSIER, 'fv-1', { montantGnf: 100000, modePaiement: 'ESPECES' });
    expect(prisma.factureVisite.updateMany).toHaveBeenCalledWith({
      where: { id: 'fv-1', payeGnf: 0, remiseGnf: 0, totalGnf: 100000 }, data: { payeGnf: { increment: 100000 } },
    });
    expect(prisma.encaissementVisite.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      numero: 'RC-2026-000001', idSession: 'sc-1', montantGnf: 100000, modePaiement: 'ESPECES', referenceTransaction: null, idCaissier: 'u-cai',
    }) });
  });

  it('jamais sans caisse ouverte', async () => {
    prisma.sessionCaisse.findFirst.mockResolvedValueOnce(null);
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 1000, modePaiement: 'ESPECES' })).rejects.toThrow(/Ouvrez votre caisse/);
  });

  it('refuse un mode non accepte, un mobile money sans reference, plus que le reste', async () => {
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 1000, modePaiement: 'MTN_MOMO', referenceTransaction: 'MP1234' })).rejects.toBeInstanceOf(ValidationError);
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 1000, modePaiement: 'ORANGE_MONEY' })).rejects.toThrow(/reference/);
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 150000, modePaiement: 'ESPECES' })).rejects.toThrow(/ne reste que 100000/);
    expect(prisma.encaissementVisite.create).not.toHaveBeenCalled();
  });

  it('si la facture a bouge pendant l encaissement, on recommence', async () => {
    prisma.factureVisite.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(encaisser(CAISSIER, 'fv-1', { montantGnf: 1000, modePaiement: 'ESPECES' })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('la remise', () => {
  it('dans le plafond, le caissier la fait seul', async () => {
    await accorderRemise(CAISSIER, 'fv-1', { montantGnf: 10000, motif: 'patient indigent' });
    expect(prisma.factureVisite.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { remiseGnf: 10000, motifRemise: 'patient indigent', idRemiseAccordeePar: 'u-cai' },
    }));
  });

  it('au-dela, il faut l accord de l administrateur, avec son bon mot de passe', async () => {
    await expect(accorderRemise(CAISSIER, 'fv-1', { montantGnf: 20000, motif: 'geste commercial' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(accorderRemise(CAISSIER, 'fv-1', { montantGnf: 20000, motif: 'geste commercial', autorisation: { telephone: '620000001', motDePasse: 'faux' } })).rejects.toBeInstanceOf(ForbiddenError);
    await accorderRemise(CAISSIER, 'fv-1', { montantGnf: 20000, motif: 'geste commercial', autorisation: { telephone: '620000001', motDePasse: 'bon-mot-de-passe' } });
    expect(prisma.factureVisite.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ idRemiseAccordeePar: 'u-adm' }) }));
  });
});

describe('annuler un encaissement', () => {
  const ENC = { id: 'e-1', idFacture: 'fv-1', montantGnf: 30000, annuleLe: null, statut: 'CONFIRME', session: { statut: 'OUVERTE' } };

  it('toujours avec l accord de l administrateur ; le paye de la facture baisse', async () => {
    prisma.encaissementVisite.findFirst.mockResolvedValue(ENC);
    await expect(annulerEncaissement(CAISSIER, 'e-1', { motif: 'erreur de montant', autorisation: { telephone: '620000001', motDePasse: 'faux' } })).rejects.toBeInstanceOf(ForbiddenError);
    await annulerEncaissement(CAISSIER, 'e-1', { motif: 'erreur de montant', autorisation: { telephone: '620000001', motDePasse: 'bon-mot-de-passe' } });
    expect(prisma.encaissementVisite.updateMany).toHaveBeenCalledWith({
      where: { id: 'e-1', annuleLe: null, statut: 'CONFIRME' },
      data: expect.objectContaining({ motifAnnulation: 'erreur de montant', idAnnulePar: 'u-cai', idAutorisePar: 'u-adm' }),
    });
    expect(prisma.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: { payeGnf: { decrement: 30000 } } });
  });

  it('jamais dans une caisse fermee', async () => {
    prisma.encaissementVisite.findFirst.mockResolvedValue({ ...ENC, session: { statut: 'CLOTUREE' } });
    await expect(annulerEncaissement(CAISSIER, 'e-1', { motif: 'erreur', autorisation: { telephone: '620000001', motDePasse: 'bon-mot-de-passe' } })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('la cloture', () => {
  beforeEach(() => {
    prisma.sessionCaisse.findUniqueOrThrow.mockResolvedValue({ montantOuvertureGnf: 50000 });
    prisma.encaissementVisite.groupBy.mockResolvedValue([{ modePaiement: 'ESPECES', _sum: { montantGnf: 200000 }, _count: 2 }]);
    prisma.sessionCaisse.updateMany.mockResolvedValue({ count: 1 });
  });

  it('compte juste : fond + especes, pas d ecart', async () => {
    prisma.sessionCaisse.findUniqueOrThrow.mockResolvedValueOnce({ montantOuvertureGnf: 50000 }).mockResolvedValueOnce({
      id: 'sc-1', statut: 'CLOTUREE', montantOuvertureGnf: 50000, ouverteLe: new Date(), clotureeLe: new Date(), montantCompteGnf: 250000, ecartGnf: 0, motifEcart: null,
    });
    await cloturerCaisse(CAISSIER, { montantCompteGnf: 250000 });
    expect(prisma.sessionCaisse.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ montantTheoriqueGnf: 250000, montantCompteGnf: 250000, ecartGnf: 0, montantEspecesEncaisseGnf: 200000 }),
    }));
  });

  it('un ecart sans motif est refuse', async () => {
    await expect(cloturerCaisse(CAISSIER, { montantCompteGnf: 240000 })).rejects.toThrow(/ecart/);
    expect(prisma.sessionCaisse.updateMany).not.toHaveBeenCalled();
  });
});

describe('les factures a encaisser', () => {
  it('seulement celles qui ont un reste, sans aucun detail medical', async () => {
    prisma.factureVisite.findMany.mockResolvedValue([
      { id: 'fv-1', numero: 'FV-1', totalGnf: 100000, remiseGnf: 0, payeGnf: 40000, creeLe: new Date(), episode: { numero: 'EP-1' }, patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo' } } },
      { id: 'fv-2', numero: 'FV-2', totalGnf: 50000, remiseGnf: 10000, payeGnf: 40000, creeLe: new Date(), episode: { numero: 'EP-2' }, patient: { utilisateur: { prenom: 'Ibrahima', nom: 'Barry' } } },
    ]);
    const liste = await facturesAEncaisser(CAISSIER);
    expect(liste.map((f) => [f.numero, f.resteGnf])).toEqual([['FV-1', 60000]]);
    expect(Object.keys(prisma.factureVisite.findMany.mock.calls[0][0].select)).not.toContain('lignes');
  });
});
