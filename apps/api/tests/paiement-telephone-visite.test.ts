// L'argent des cliniques, lot 3b : payer sur son telephone, ou en ligne (2026-12-03).
//
// Ce que ce fichier tient :
//   - la caisse envoie la demande sur le telephone du patient ; l'argent n'est
//     compte qu'a la confirmation de l'operateur, jamais deux fois ;
//   - une demande refusee d'emblee echoue aussitot ;
//   - un paiement acquis ne redescend jamais, meme abandonne a la caisse ;
//   - la caisse ne ferme pas avec une demande en attente ;
//   - le patient paie le reste de SA facture, moins ce qui attend deja.
import { ConflictError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    sessionCaisse: { findFirst: jest.fn(), findUniqueOrThrow: jest.fn(), updateMany: jest.fn() },
    factureVisite: { findFirst: jest.fn(), update: jest.fn() },
    encaissementVisite: { create: jest.fn(), update: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), findFirst: jest.fn(), aggregate: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
    reglesCaisse: { findUnique: jest.fn() },
    sejour: { findMany: jest.fn(async () => []) },
    renduVisite: { aggregate: jest.fn(async () => ({ _sum: { montantGnf: 0 }, _count: { _all: 0 } })) },
    $transaction: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async () => 'RC-2026-000009') }));
jest.mock('../src/services/chapchap.service', () => ({
  pullEstConfigure: jest.fn(() => true),
  chapchapEstConfigure: jest.fn(() => true),
  estPaye: (s: string) => s === 'success',
  estEnCours: (s: string) => s === 'pending' || s === 'initiating',
  relireOperation: jest.fn(),
}));
jest.mock('../src/services/paiement.service', () => ({ MIN_MONTANT_PASSERELLE_GNF: 3000, ouvrirPaiementMobile: jest.fn() }));
jest.mock('../src/services/paiement-demo.service', () => ({ paiementsDemoActifs: jest.fn(async () => false) }));
jest.mock('../src/services/document-emetteur.service', () => ({ identiteDocument: jest.fn() }));
jest.mock('../src/services/annulations-teleconsultation.service', () => ({
  traiterPaiementTardif: jest.fn(async () => null), prevenirPaiementTardif: jest.fn(),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $transaction: M } };
const chapchap = jest.requireMock('../src/services/chapchap.service') as Record<string, M>;
const { ouvrirPaiementMobile } = jest.requireMock('../src/services/paiement.service') as { ouvrirPaiementMobile: M };
const { paiementsDemoActifs } = jest.requireMock('../src/services/paiement-demo.service') as { paiementsDemoActifs: M };
const tardif = jest.requireMock('../src/services/annulations-teleconsultation.service') as { traiterPaiementTardif: M; prevenirPaiementTardif: M };

import { appliquerStatutEncaissement, cloturerCaisse, demanderSurTelephone } from '../src/services/caisse-clinique.service';
import { payerFactureVisite } from '../src/services/paiement-visite.service';

const CAISSIER = { userId: 'u-cai', role: 'CAISSIER' } as never;
const FACTURE = { statut: 'OUVERTE', totalGnf: 100000, remiseGnf: 0, payeGnf: 0, idStructure: 'cl-1', patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo', telephone: '620000099' } } };
const VUE = {
  id: 'fv-1', numero: 'FV-1', statut: 'OUVERTE', totalGnf: 100000, remiseGnf: 0, payeGnf: 0, creeLe: new Date(), motifRemise: null,
  lignes: [], episode: { numero: 'EP-1' }, patient: { utilisateur: { prenom: 'Awa', nom: 'Diallo' } }, encaissements: [],
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(prisma));
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
  prisma.utilisateur.findMany.mockResolvedValue([]);
  prisma.sessionCaisse.findFirst.mockResolvedValue({ id: 'sc-1' });
  prisma.reglesCaisse.findUnique.mockResolvedValue(null);
  prisma.factureVisite.findFirst.mockImplementation(async ({ select }: { select: Record<string, unknown> }) => (select['encaissements'] ? VUE : FACTURE));
  prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: null } });
  prisma.encaissementVisite.create.mockResolvedValue({ id: 'e-9' });
  prisma.encaissementVisite.updateMany.mockResolvedValue({ count: 1 });
  ouvrirPaiementMobile.mockResolvedValue({ operationId: 'pull:req-1', urlPaiement: '', montantGnf: 100000 });
});

describe('la demande sur le telephone, depuis la caisse', () => {
  it('cree un paiement en attente, puis envoie la demande avec la commande FVI-', async () => {
    await demanderSurTelephone(CAISSIER, 'fv-1', { montantGnf: 100000, modePaiement: 'ORANGE_MONEY', numero: '620 00 00 99' });
    expect(prisma.encaissementVisite.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      canal: 'TELEPHONE', statut: 'EN_ATTENTE', idSession: 'sc-1', montantGnf: 100000, numeroPayeur: '620000099',
    }), select: { id: true } });
    expect(ouvrirPaiementMobile).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'FVI-e-9', numero: '620000099', nomClient: 'Awa Diallo' }));
    expect(prisma.encaissementVisite.update).toHaveBeenCalledWith({ where: { id: 'e-9' }, data: { idOperation: 'pull:req-1', urlPaiement: null } });
    // Rien n'est encore compte dans la facture.
    expect(prisma.factureVisite.update).not.toHaveBeenCalled();
  });

  it('jamais plus que le reste, moins ce qui attend deja', async () => {
    prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: 80000 } });
    await expect(demanderSurTelephone(CAISSIER, 'fv-1', { montantGnf: 30000, modePaiement: 'ORANGE_MONEY', numero: '620000099' })).rejects.toThrow(/ne reste que 20000/);
  });

  it('refusee d emblee par l operateur : le paiement echoue aussitot', async () => {
    ouvrirPaiementMobile.mockRejectedValueOnce(new ValidationError('Numero inconnu de l operateur'));
    await expect(demanderSurTelephone(CAISSIER, 'fv-1', { montantGnf: 100000, modePaiement: 'MTN_MOMO', numero: '660000000' })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.encaissementVisite.update).toHaveBeenCalledWith({ where: { id: 'e-9' }, data: { statut: 'ECHOUE' } });
  });

  it('sans la permission Pull de Chap Chap Pay, on le dit', async () => {
    chapchap['pullEstConfigure']!.mockReturnValueOnce(false);
    await expect(demanderSurTelephone(CAISSIER, 'fv-1', { montantGnf: 100000, modePaiement: 'ORANGE_MONEY', numero: '620000099' })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('la decision unique', () => {
  it('confirme : le paiement compte, une seule fois', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue({ id: 'e-9', statut: 'EN_ATTENTE', idFacture: 'fv-1', montantGnf: 100000 });
    const issue = await appliquerStatutEncaissement('e-9', 'success', { referenceTransaction: 'OM-778899' });
    expect(issue).toEqual({ changee: true, dejaPayee: false });
    expect(prisma.encaissementVisite.updateMany).toHaveBeenCalledWith({
      where: { id: 'e-9', statut: { in: ['EN_ATTENTE', 'ECHOUE'] } }, data: { statut: 'CONFIRME', referenceTransaction: 'OM-778899' },
    });
    expect(prisma.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: { payeGnf: { increment: 100000 } } });
    // Lot T6 : le controle du paiement tardif, dans la meme transaction, apres la hausse.
    expect(tardif.traiterPaiementTardif).toHaveBeenCalledWith(prisma, 'e-9');
    expect(prisma.factureVisite.update.mock.invocationCallOrder[0]).toBeLessThan(tardif.traiterPaiementTardif.mock.invocationCallOrder[0]);
    expect(tardif.prevenirPaiementTardif).not.toHaveBeenCalled();
  });

  it('lot T6 : un paiement « echoue » confirme plus tard passe aussi par le controle ; le patient est prevenu apres', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue({ id: 'e-9', statut: 'ECHOUE', idFacture: 'fv-1', montantGnf: 100000 });
    const p = { idRendezVous: 'rdv-1', numero: 'RS-1', montantGnf: 100000, devenuAbsent: true };
    tardif.traiterPaiementTardif.mockResolvedValueOnce(p);
    expect(await appliquerStatutEncaissement('e-9', 'success')).toEqual({ changee: true, dejaPayee: false });
    expect(tardif.prevenirPaiementTardif).toHaveBeenCalledWith(p);
  });

  it('lot T6 : si le remboursement ne peut pas etre cree, la confirmation est annulee (le rappel sera rejoue)', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue({ id: 'e-9', statut: 'EN_ATTENTE', idFacture: 'fv-1', montantGnf: 100000 });
    tardif.traiterPaiementTardif.mockRejectedValueOnce(new Error('contrainte'));
    await expect(appliquerStatutEncaissement('e-9', 'success')).rejects.toThrow('contrainte');
    expect(tardif.prevenirPaiementTardif).not.toHaveBeenCalled();
  });

  it('un rappel rejoue sur un paiement confirme ne touche a rien', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue({ id: 'e-9', statut: 'CONFIRME', idFacture: 'fv-1', montantGnf: 100000 });
    expect(await appliquerStatutEncaissement('e-9', 'success')).toEqual({ changee: false, dejaPayee: true });
    expect(prisma.factureVisite.update).not.toHaveBeenCalled();
    expect(tardif.traiterPaiementTardif).not.toHaveBeenCalled();
  });

  it('un echec final passe en echoue ; un paiement en cours attend', async () => {
    prisma.encaissementVisite.findUnique.mockResolvedValue({ id: 'e-9', statut: 'EN_ATTENTE', idFacture: 'fv-1', montantGnf: 100000 });
    await appliquerStatutEncaissement('e-9', 'pending');
    expect(prisma.encaissementVisite.updateMany).not.toHaveBeenCalled();
    await appliquerStatutEncaissement('e-9', 'error');
    expect(prisma.encaissementVisite.updateMany).toHaveBeenCalledWith({ where: { id: 'e-9', statut: 'EN_ATTENTE' }, data: { statut: 'ECHOUE' } });
  });
});

describe('la caisse ne ferme pas avec une demande en attente', () => {
  it('le dit', async () => {
    prisma.sessionCaisse.findUniqueOrThrow.mockResolvedValue({ montantOuvertureGnf: 0 });
    prisma.encaissementVisite.count.mockResolvedValue(1);
    await expect(cloturerCaisse(CAISSIER, { montantCompteGnf: 0 })).rejects.toThrow(/attend sa confirmation/);
    expect(prisma.sessionCaisse.updateMany).not.toHaveBeenCalled();
  });
});

describe('le patient paie en ligne', () => {
  it('le reste de sa facture, moins ce qui attend deja, sans caisse', async () => {
    prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: 40000 } });
    const lance = await payerFactureVisite('u-pat', 'fv-1', { modePaiement: 'ORANGE_MONEY' });
    expect(prisma.factureVisite.findFirst.mock.calls[0][0].where).toEqual({ id: 'fv-1', patient: { idUtilisateur: 'u-pat' } });
    expect(prisma.encaissementVisite.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      canal: 'EN_LIGNE', statut: 'EN_ATTENTE', montantGnf: 60000, numeroPayeur: '620000099',
    }), select: { id: true } });
    expect(prisma.encaissementVisite.create.mock.calls[0][0].data.idSession).toBeUndefined();
    expect(lance).toEqual({ idEncaissement: 'e-9', urlPaiement: null, statut: 'EN_ATTENTE' });
  });

  it('pas la facture d un autre ; rien a payer s il attend deja tout', async () => {
    prisma.factureVisite.findFirst.mockResolvedValueOnce(null);
    await expect(payerFactureVisite('u-autre', 'fv-1', { modePaiement: 'ORANGE_MONEY' })).rejects.toBeInstanceOf(NotFoundError);
    prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: 100000 } });
    await expect(payerFactureVisite('u-pat', 'fv-1', { modePaiement: 'ORANGE_MONEY' })).rejects.toBeInstanceOf(ConflictError);
  });
});

// Les paiements en mode demo (2026-12-30) : rien n'est debite, le paiement
// compte tout de suite, par la meme decision unique.
describe('en mode demo', () => {
  const DEMO = { operationId: 'demo:abc', urlPaiement: '', montantGnf: 100000, statut: 'success', referenceTransaction: 'DEMO-ABC123ABC123' };

  beforeEach(() => {
    paiementsDemoActifs.mockResolvedValue(true);
    ouvrirPaiementMobile.mockResolvedValue(DEMO);
    prisma.encaissementVisite.findUnique.mockResolvedValue({ id: 'e-9', statut: 'EN_ATTENTE', idFacture: 'fv-1', montantGnf: 100000 });
  });
  afterEach(() => {
    paiementsDemoActifs.mockResolvedValue(false);
    chapchap['chapchapEstConfigure']!.mockReturnValue(true);
    chapchap['pullEstConfigure']!.mockReturnValue(true);
  });

  it('le patient paie sans passerelle configuree : confirme aussitot, avec la reference DEMO-', async () => {
    chapchap['chapchapEstConfigure']!.mockReturnValue(false);
    const lance = await payerFactureVisite('u-pat', 'fv-1', { modePaiement: 'MTN_MOMO' });
    expect(lance).toEqual({ idEncaissement: 'e-9', urlPaiement: null, statut: 'CONFIRME' });
    expect(prisma.encaissementVisite.updateMany).toHaveBeenCalledWith({
      where: { id: 'e-9', statut: { in: ['EN_ATTENTE', 'ECHOUE'] } }, data: { statut: 'CONFIRME', referenceTransaction: 'DEMO-ABC123ABC123' },
    });
    expect(prisma.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: { payeGnf: { increment: 100000 } } });
  });

  it('la caisse demande sur le telephone meme sans la permission Pull', async () => {
    chapchap['pullEstConfigure']!.mockReturnValue(false);
    await demanderSurTelephone(CAISSIER, 'fv-1', { montantGnf: 100000, modePaiement: 'ORANGE_MONEY', numero: '620000099' });
    expect(prisma.encaissementVisite.update).toHaveBeenCalledWith({ where: { id: 'e-9' }, data: { idOperation: 'demo:abc', urlPaiement: null } });
    expect(prisma.factureVisite.update).toHaveBeenCalledWith({ where: { id: 'fv-1' }, data: { payeGnf: { increment: 100000 } } });
  });

  it('hors demo, sans passerelle, le patient est toujours renvoye a la caisse', async () => {
    paiementsDemoActifs.mockResolvedValue(false);
    chapchap['chapchapEstConfigure']!.mockReturnValue(false);
    await expect(payerFactureVisite('u-pat', 'fv-1', { modePaiement: 'MTN_MOMO' })).rejects.toBeInstanceOf(ConflictError);
  });
});
