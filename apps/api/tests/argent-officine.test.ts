// R5 (2026-12-26) : dettes fournisseurs, depenses, resultat du mois, export, cloture.
jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    utilisateur: { findUnique: jest.fn() },
    fournisseur: { findMany: jest.fn(), findFirst: jest.fn() },
    approvisionnement: { findMany: jest.fn(), aggregate: jest.fn() },
    paiementFournisseur: { findMany: jest.fn(), create: jest.fn(), aggregate: jest.fn() },
    retourFournisseur: { findMany: jest.fn() },
    clotureMoisOfficine: { findUnique: jest.fn(), upsert: jest.fn(), updateMany: jest.fn() },
    depenseOfficine: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), createMany: jest.fn(), updateMany: jest.fn() },
    depenseProgrammee: { findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn(), findFirst: jest.fn() },
    venteComptoir: { findMany: jest.fn() },
    remboursementVente: { aggregate: jest.fn(), findMany: jest.fn() },
    lotStock: { findMany: jest.fn() },
  };
  return { prisma };
});

import {
  annulerDepense, champCsv, cloturerMois, creerDepense, dettesFournisseurs, exportComptable, payerFournisseur, repartir, resultatDuMois, rouvrirMois, depensesDuMois,
} from '../src/services/argent-officine.service';
import { ConflictError, ValidationError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const titulaire = { userId: 'u-tit', role: 'PHARMACIEN' } as unknown as JwtPayload;
const MAINTENANT = new Date('2026-12-26T10:00:00Z');

const facture = (id: string, date: string, montant: number) => ({ id, numero: `AP-${id}`, numeroFacture: `F-${id}`, dateFacture: new Date(date), montantTotalGnf: montant, idFournisseur: 'f-1' });
const paiement = (montant: number, idApprovisionnement: string | null = null) => ({ id: `p-${montant}`, montantGnf: montant, mode: 'ESPECES', reference: null, payeLe: new Date('2026-12-20'), idFournisseur: 'f-1', idApprovisionnement });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'ph-1' });
  prisma.fournisseur.findMany.mockResolvedValue([{ id: 'f-1', nom: 'Laborex', delaiPaiementJours: 30 }]);
  prisma.fournisseur.findFirst.mockResolvedValue({ id: 'f-1' });
  prisma.approvisionnement.findMany.mockResolvedValue([facture('a1', '2026-10-01', 100_000), facture('a2', '2026-12-10', 50_000)]);
  prisma.paiementFournisseur.findMany.mockResolvedValue([]);
  prisma.retourFournisseur.findMany.mockResolvedValue([]);
  prisma.clotureMoisOfficine.findUnique.mockResolvedValue(null);
  prisma.depenseProgrammee.findMany.mockResolvedValue([]);
  prisma.depenseOfficine.findMany.mockResolvedValue([]);
  prisma.venteComptoir.findMany.mockResolvedValue([]);
  prisma.remboursementVente.aggregate.mockResolvedValue({ _sum: { montantGnf: null } });
  prisma.remboursementVente.findMany.mockResolvedValue([]);
  prisma.approvisionnement.aggregate.mockResolvedValue({ _sum: { montantTotalGnf: null } });
  prisma.paiementFournisseur.aggregate.mockResolvedValue({ _sum: { montantGnf: null } });
  prisma.lotStock.findMany.mockResolvedValue([]);
});

describe('dettes fournisseurs', () => {
  it('repartir : la facture nommee d\'abord, puis le reste aux plus anciennes', () => {
    const r = repartir([facture('a2', '2026-12-10', 50_000), facture('a1', '2026-10-01', 100_000)], [paiement(20_000, 'a2'), paiement(30_000)] as never, 10_000);
    expect(r.get('a2')).toBe(30_000);
    expect(r.get('a1')).toBe(60_000);
  });

  it('le solde, l\'echu et les factures ouvertes', async () => {
    prisma.paiementFournisseur.findMany.mockResolvedValue([paiement(40_000)]);
    prisma.retourFournisseur.findMany.mockResolvedValue([{ idFournisseur: 'f-1', valeurGnf: 10_000 }]);
    const v = await dettesFournisseurs(titulaire);
    expect(v.totalGnf).toBe(100_000);
    const f = v.fournisseurs[0]!;
    expect(f.soldeGnf).toBe(100_000);
    // La facture d'octobre (echue au 31/10) garde 50 000 ; celle de decembre n'est pas echue.
    expect(f.factures.map((x) => [x.idApprovisionnement, x.resteGnf, x.echue])).toEqual([['a1', 50_000, true], ['a2', 50_000, false]]);
    expect(v.echuGnf).toBe(50_000);
  });

  it('refuse de payer plus que le du, ou plus que le reste de la facture', async () => {
    await expect(payerFournisseur(titulaire, { idFournisseur: 'f-1', montantGnf: 200_000, mode: 'ESPECES' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    await expect(payerFournisseur(titulaire, { idFournisseur: 'f-1', idApprovisionnement: 'a2', montantGnf: 60_000, mode: 'VIREMENT' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.paiementFournisseur.create).not.toHaveBeenCalled();
  });

  it('un reglement partiel est enregistre', async () => {
    await payerFournisseur(titulaire, { idFournisseur: 'f-1', idApprovisionnement: 'a1', montantGnf: 30_000, mode: 'ORANGE_MONEY', reference: ' OM123 ', payeLe: '2026-12-24' }, MAINTENANT);
    expect(prisma.paiementFournisseur.create).toHaveBeenCalledWith({ data: expect.objectContaining({ idApprovisionnement: 'a1', montantGnf: 30_000, reference: 'OM123', idSaisiPar: 'u-tit' }) });
  });

  it('refuse une date future et un mois cloture', async () => {
    await expect(payerFournisseur(titulaire, { idFournisseur: 'f-1', montantGnf: 1_000, mode: 'ESPECES', payeLe: '2027-02-01' }, MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
    prisma.clotureMoisOfficine.findUnique.mockResolvedValue({ reouvertLe: null });
    await expect(payerFournisseur(titulaire, { idFournisseur: 'f-1', montantGnf: 1_000, mode: 'ESPECES', payeLe: '2026-11-15' }, MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('depenses', () => {
  it('ecrit les depenses programmees dont le jour est passe, une fois', async () => {
    prisma.depenseProgrammee.findMany.mockResolvedValueOnce([
      { id: 'dp-1', categorie: 'LOYER', libelle: 'Loyer', montantGnf: 3_000_000, jourDuMois: 5, idCreePar: 'u-tit' },
      { id: 'dp-2', categorie: 'SALAIRES', libelle: 'Salaires', montantGnf: 5_000_000, jourDuMois: 28, idCreePar: 'u-tit' },
    ]);
    prisma.depenseOfficine.createMany.mockResolvedValue({ count: 1 });
    await depensesDuMois(titulaire, '2026-12', MAINTENANT);
    const data = prisma.depenseOfficine.createMany.mock.calls[0]![0];
    expect(data.skipDuplicates).toBe(true);
    expect(data.data).toEqual([expect.objectContaining({ idProgrammee: 'dp-1', moisProgramme: '2026-12', idSaisiPar: 'u-tit' })]);
  });

  it('rien n\'est ecrit dans un mois futur', async () => {
    await depensesDuMois(titulaire, '2027-03', MAINTENANT);
    expect(prisma.depenseOfficine.createMany).not.toHaveBeenCalled();
  });

  it('une depense dans un mois cloture est refusee', async () => {
    prisma.clotureMoisOfficine.findUnique.mockResolvedValue({ reouvertLe: null });
    await expect(creerDepense(titulaire, { categorie: 'EAU', libelle: 'Facture SEG', montantGnf: 200_000, dateDepense: '2026-11-03' }, MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
  });

  it('une annulation garde la depense et son motif', async () => {
    prisma.depenseOfficine.findFirst.mockResolvedValue({ id: 'd-1', categorie: 'EAU', libelle: 'SEG', montantGnf: 1_000, dateDepense: new Date('2026-12-02'), idProgrammee: null, annuleeLe: null, motifAnnulation: null });
    prisma.depenseOfficine.updateMany.mockResolvedValue({ count: 1 });
    const v = await annulerDepense(titulaire, 'd-1', ' saisie en double ');
    expect(v.annulee).toBe(true);
    expect(prisma.depenseOfficine.updateMany).toHaveBeenCalledWith({ where: { id: 'd-1', annuleeLe: null }, data: expect.objectContaining({ motifAnnulation: 'saisie en double' }) });
  });
});

describe('resultat du mois et cloture', () => {
  beforeEach(() => {
    prisma.venteComptoir.findMany.mockResolvedValue([
      { montantNetGnf: 30_000, lignes: [{ lotsConsommes: [{ idLot: 'l-1', quantite: 2 }, { idLot: 'l-2', quantite: 1 }] }] },
      { montantNetGnf: 20_000, lignes: [{ lotsConsommes: 'corrompu' }] },
    ]);
    prisma.remboursementVente.aggregate.mockResolvedValue({ _sum: { montantGnf: 5_000 } });
    prisma.lotStock.findMany.mockResolvedValue([{ id: 'l-1', prixAchatGnf: 6_000 }, { id: 'l-2', prixAchatGnf: 0 }]);
    prisma.depenseOfficine.findMany.mockResolvedValue([{ categorie: 'LOYER', montantGnf: 10_000 }, { categorie: 'EAU', montantGnf: 2_000 }]);
  });

  it('ventes - remboursements - cout d\'achat - depenses', async () => {
    const r = await resultatDuMois(titulaire, '2026-11', MAINTENANT);
    expect(r.chiffreAffairesGnf).toBe(45_000);
    expect(r.coutAchatsVendusGnf).toBe(12_000);
    expect(r.margeBruteGnf).toBe(33_000);
    expect(r.depensesGnf).toBe(12_000);
    expect(r.resultatGnf).toBe(21_000);
    expect(r.lotsSansPrix).toBe(1);
    expect(r.depensesParCategorie[0]).toEqual({ categorie: 'LOYER', montantGnf: 10_000 });
    expect(r.peutCloturer).toBe(true);
  });

  it('un mois cloture garde ses chiffres figes', async () => {
    prisma.clotureMoisOfficine.findUnique.mockResolvedValue({
      reouvertLe: null, closLe: new Date('2026-12-02'), chiffreAffairesGnf: 1, coutAchatsVendusGnf: 0, depensesGnf: 0, resultatGnf: 1,
      closPar: { prenom: 'A', nom: 'B' }, motifReouverture: null,
    });
    const r = await resultatDuMois(titulaire, '2026-11', MAINTENANT);
    expect(r.resultatGnf).toBe(1);
    expect(r.cloture?.par).toBe('A B');
    expect(r.peutCloturer).toBe(false);
  });

  it('le mois en cours ne se cloture pas', async () => {
    await expect(cloturerMois(titulaire, '2026-12', MAINTENANT)).rejects.toBeInstanceOf(ValidationError);
  });

  it('la cloture fige les chiffres du moment', async () => {
    await cloturerMois(titulaire, '2026-11', MAINTENANT);
    expect(prisma.clotureMoisOfficine.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ mois: '2026-11', resultatGnf: 21_000, idClosPar: 'u-tit' }),
    }));
  });

  it('rouvrir demande un mois cloture', async () => {
    prisma.clotureMoisOfficine.updateMany.mockResolvedValue({ count: 0 });
    await expect(rouvrirMois(titulaire, '2026-11', 'oubli d une facture', MAINTENANT)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('export comptable', () => {
  it('champCsv neutralise les formules et echappe les separateurs', () => {
    expect(champCsv('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(champCsv('a;b')).toBe('"a;b"');
    expect(champCsv(-500)).toBe('-500');
  });

  it('les ventes par jour et moyen, puis les autres pieces, triees par date', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([
      { creeLe: new Date('2026-11-02T09:00:00Z'), montantNetGnf: 1_000, modePaiement: 'ESPECES' },
      { creeLe: new Date('2026-11-02T15:00:00Z'), montantNetGnf: 2_000, modePaiement: 'ESPECES' },
    ]);
    prisma.approvisionnement.findMany.mockResolvedValue([{ dateFacture: new Date('2026-11-01T12:00:00Z'), numero: 'AP-1', numeroFacture: null, fournisseur: 'Laborex', montantTotalGnf: 9_000 }]);
    const { nom, csv } = await exportComptable(titulaire, '2026-11');
    expect(nom).toBe('comptes-2026-11.csv');
    const lignes = csv.replace('\uFEFF', '').trim().split('\r\n');
    expect(lignes[0]).toBe('Date;Type;Piece;Libelle;Tiers;MontantGNF;Mode');
    expect(lignes[1]).toBe('2026-11-01;ACHAT;AP-1;Facture fournisseur;Laborex;-9000;');
    expect(lignes[2]).toBe('2026-11-02;VENTES;;Ventes au comptoir;;3000;ESPECES');
  });
});
