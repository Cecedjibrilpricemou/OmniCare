// PH4 (2026-12-26) : fournisseurs, commandes, receptions partielles, retours, prix.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn() },
    fournisseur: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    stock: { findMany: jest.fn(), updateMany: jest.fn() },
    lotStock: { findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    medicament: { count: jest.fn() },
    commandeFournisseur: { create: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
    ligneCommandeFournisseur: { updateMany: jest.fn(), findMany: jest.fn(), createMany: jest.fn() },
    retourFournisseur: { create: jest.fn(), findUniqueOrThrow: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
    mouvementStock: { create: jest.fn() },
  };
  prisma.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return { prisma };
});
jest.mock('../src/services/numero.service', () => ({ prochainNumero: jest.fn(async (p: string) => `${p}-0001`) }));
jest.mock('../src/services/approvisionnement.service', () => ({ enregistrerApprovisionnement: jest.fn() }));

import {
  annulerCommande, comparerPrix, creerCommande, creerFournisseur, creerRetour, envoyerCommande, recevoirCommande, solderCommande, suggestionCommande,
} from '../src/services/achats.service';
import { ConflictError, NotFoundError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const { enregistrerApprovisionnement } = jest.requireMock('../src/services/approvisionnement.service') as { enregistrerApprovisionnement: M };

const titulaire = { userId: 'u-tit', role: 'PHARMACIEN' } as unknown as JwtPayload;
const fiche = { id: 'f-1', nom: 'Laborex Guinee', telephone: null, email: null, adresse: null, delaiPaiementJours: 30, actif: true };
const commandeRow = (statut: string, lignes = [{ id: 'l-1', idMedicament: 'm-1', quantiteCommandee: 10, quantiteRecue: 0, prixUnitaireGnf: 1_000, medicament: { libelle: 'Amoxicilline' } }]) => ({
  id: 'c-1', numero: 'CF-0001', statut, note: null, creeLe: new Date('2026-12-26T08:00:00Z'), envoyeeLe: null, closeLe: null,
  idFournisseur: 'f-1', fournisseur: fiche, creePar: { prenom: 'A', nom: 'B' }, structure: { nom: 'Pharmacie du Port' }, lignes,
});

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-1' });
  prisma.fournisseur.findFirst.mockResolvedValue(fiche);
  prisma.medicament.count.mockResolvedValue(1);
  prisma.commandeFournisseur.create.mockResolvedValue({ id: 'c-1' });
  prisma.commandeFournisseur.findFirst.mockResolvedValue(commandeRow('BROUILLON'));
  prisma.commandeFournisseur.updateMany.mockResolvedValue({ count: 1 });
  prisma.ligneCommandeFournisseur.updateMany.mockResolvedValue({ count: 1 });
  enregistrerApprovisionnement.mockImplementation(async (_u: unknown, _dto: unknown, options: { apres?: (tx: unknown) => Promise<void> }) => {
    if (options?.apres) await options.apres(prisma);
    return {};
  });
});

describe('fournisseurs', () => {
  it('refuse un delai de paiement hors bornes, et un nom deja pris', async () => {
    await expect(creerFournisseur(titulaire, { nom: 'Laborex', delaiPaiementJours: 400 })).rejects.toBeInstanceOf(ValidationError);
    const { Prisma } = jest.requireActual('../src/config/generated/client/client');
    prisma.fournisseur.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }));
    await expect(creerFournisseur(titulaire, { nom: 'Laborex' })).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('suggestionCommande', () => {
  it('propose les produits sous le seuil, avec le dernier prix et fournisseur', async () => {
    prisma.stock.findMany.mockResolvedValue([
      { quantite: 2, seuilAlerte: 10, unite: 'boite', idMedicament: 'm-1', medicament: { libelle: 'Amoxicilline' } },
      { quantite: 50, seuilAlerte: 10, unite: 'boite', idMedicament: 'm-2', medicament: { libelle: 'Paracetamol' } },
    ]);
    prisma.lotStock.findMany.mockResolvedValue([
      { prixAchatGnf: 1_200, stock: { idMedicament: 'm-1' }, approvisionnement: { fournisseur: 'Laborex Guinee' } },
      { prixAchatGnf: 900, stock: { idMedicament: 'm-1' }, approvisionnement: { fournisseur: 'Ancien' } },
    ]);
    const s = await suggestionCommande(titulaire);
    expect(s).toEqual([expect.objectContaining({ idMedicament: 'm-1', quantiteProposee: 18, dernierPrixGnf: 1_200, dernierFournisseur: 'Laborex Guinee' })]);
  });
});

describe('commandes', () => {
  it('refuse un produit en double et un fournisseur inactif', async () => {
    await expect(creerCommande(titulaire, { idFournisseur: 'f-1', lignes: [{ idMedicament: 'm-1', quantite: 1 }, { idMedicament: 'm-1', quantite: 2 }] }))
      .rejects.toBeInstanceOf(ValidationError);
    prisma.fournisseur.findFirst.mockResolvedValueOnce({ ...fiche, actif: false });
    await expect(creerCommande(titulaire, { idFournisseur: 'f-1', lignes: [{ idMedicament: 'm-1', quantite: 1 }] })).rejects.toBeInstanceOf(ValidationError);
  });

  it('cree la commande numerotee avec ses lignes', async () => {
    const c = await creerCommande(titulaire, { idFournisseur: 'f-1', lignes: [{ idMedicament: 'm-1', quantite: 10, prixUnitaireGnf: 1_000 }] });
    expect(prisma.commandeFournisseur.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ numero: 'CF-0001', idFournisseur: 'f-1' }) }));
    expect(c.montantGnf).toBe(10_000);
    expect(c.nomStructure).toBe('Pharmacie du Port');
  });

  it('envoyer, annuler et solder respectent le statut', async () => {
    await envoyerCommande(titulaire, 'c-1');
    expect(prisma.commandeFournisseur.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'c-1', statut: { in: ['BROUILLON'] } } }));
    prisma.commandeFournisseur.findFirst.mockResolvedValue(commandeRow('RECUE_EN_PARTIE'));
    await expect(annulerCommande(titulaire, 'c-1')).rejects.toBeInstanceOf(ConflictError);
    await solderCommande(titulaire, 'c-1');
    expect(prisma.commandeFournisseur.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ statut: 'RECUE' }) }));
  });
});

describe('recevoirCommande', () => {
  it('une livraison partielle laisse la commande recue en partie', async () => {
    prisma.ligneCommandeFournisseur.findMany.mockResolvedValue([{ quantiteCommandee: 10, quantiteRecue: 4 }]);
    await recevoirCommande(titulaire, 'c-1', { dateFacture: '2026-12-26', lignes: [{ idLigne: 'l-1', quantite: 4, numeroLot: 'A1', datePeremption: '2028-01-01' }] });
    expect(enregistrerApprovisionnement).toHaveBeenCalledWith(titulaire, expect.objectContaining({
      idFournisseur: 'f-1', lignes: [expect.objectContaining({ idMedicament: 'm-1', quantite: 4, numeroLot: 'A1', prixAchatGnf: 1_000 })],
    }), expect.objectContaining({ idCommande: 'c-1' }));
    expect(prisma.commandeFournisseur.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { statut: 'RECUE_EN_PARTIE' } }));
  });

  it('tout recu : la commande est recue', async () => {
    prisma.ligneCommandeFournisseur.findMany.mockResolvedValue([{ quantiteCommandee: 10, quantiteRecue: 10 }]);
    await recevoirCommande(titulaire, 'c-1', { dateFacture: '2026-12-26', lignes: [{ idLigne: 'l-1', quantite: 10 }] }, new Date('2026-12-26T12:00:00Z'));
    expect(prisma.commandeFournisseur.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { statut: 'RECUE', closeLe: new Date('2026-12-26T12:00:00Z') } }));
  });

  it('refuse plus que le reste, une ligne etrangere, une commande close', async () => {
    await expect(recevoirCommande(titulaire, 'c-1', { dateFacture: '2026-12-26', lignes: [{ idLigne: 'l-1', quantite: 11 }] })).rejects.toBeInstanceOf(ValidationError);
    await expect(recevoirCommande(titulaire, 'c-1', { dateFacture: '2026-12-26', lignes: [{ idLigne: 'l-9', quantite: 1 }] })).rejects.toBeInstanceOf(ValidationError);
    prisma.commandeFournisseur.findFirst.mockResolvedValueOnce(commandeRow('ANNULEE'));
    await expect(recevoirCommande(titulaire, 'c-1', { dateFacture: '2026-12-26', lignes: [{ idLigne: 'l-1', quantite: 1 }] })).rejects.toBeInstanceOf(ConflictError);
    expect(enregistrerApprovisionnement).not.toHaveBeenCalled();
  });
});

describe('creerRetour', () => {
  beforeEach(() => {
    prisma.lotStock.findFirst.mockResolvedValue({ id: 'lot-1', quantite: 5, idStock: 'st-1', prixAchatGnf: 1_000, stock: { idMedicament: 'm-1' } });
    prisma.lotStock.updateMany.mockResolvedValue({ count: 1 });
    prisma.stock.updateMany.mockResolvedValue({ count: 1 });
    prisma.retourFournisseur.create.mockResolvedValue({ id: 'r-1' });
    prisma.retourFournisseur.findUniqueOrThrow.mockResolvedValue({
      id: 'r-1', numero: 'RF-0001', quantite: 2, motif: 'Boites abimees', valeurGnf: 2_000, creeLe: new Date(), fournisseur: fiche,
      creePar: { prenom: 'A', nom: 'B' }, structure: { nom: 'Pharmacie du Port' }, lot: { numeroLot: 'A1', stock: { medicament: { libelle: 'Amoxicilline' } } },
    });
  });

  it('baisse le lot et le stock, ecrit la sortie et le bon de retour', async () => {
    const r = await creerRetour(titulaire, { idLot: 'lot-1', idFournisseur: 'f-1', quantite: 2, motif: 'Boites abimees' });
    expect(prisma.retourFournisseur.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ numero: 'RF-0001', valeurGnf: 2_000 }) }));
    expect(prisma.mouvementStock.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ type: 'SORTIE', quantite: -2, reference: 'r-1' }) }));
    expect(r.produit).toBe('Amoxicilline');
  });

  it('refuse plus que le lot, et un lot d une autre officine', async () => {
    await expect(creerRetour(titulaire, { idLot: 'lot-1', idFournisseur: 'f-1', quantite: 6, motif: 'Boites abimees' })).rejects.toBeInstanceOf(ValidationError);
    prisma.lotStock.findFirst.mockResolvedValueOnce(null);
    await expect(creerRetour(titulaire, { idLot: 'x', idFournisseur: 'f-1', quantite: 1, motif: 'Boites abimees' })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('comparerPrix', () => {
  it('donne dernier prix et moyenne par fournisseur, du moins cher au plus cher', async () => {
    prisma.lotStock.findMany.mockResolvedValue([
      { prixAchatGnf: 1_200, approvisionnement: { fournisseur: 'Laborex Guinee', idFournisseur: 'f-1', dateFacture: new Date('2026-12-20') } },
      { prixAchatGnf: 1_000, approvisionnement: { fournisseur: 'Laborex Guinee', idFournisseur: 'f-1', dateFacture: new Date('2026-11-20') } },
      { prixAchatGnf: 1_100, approvisionnement: { fournisseur: 'Ubipharm', idFournisseur: null, dateFacture: new Date('2026-12-01') } },
    ]);
    const p = await comparerPrix(titulaire, 'm-1');
    expect(p.map((x) => x.fournisseur)).toEqual(['Ubipharm', 'Laborex Guinee']);
    expect(p[1]).toMatchObject({ dernierPrixGnf: 1_200, prixMoyenGnf: 1_100, livraisons: 2 });
  });
});
