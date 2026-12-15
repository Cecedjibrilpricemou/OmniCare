// L'activite d'une pharmacie rattachee, vue par l'administrateur de sa
// clinique (2026-12-05), ou par le metier qui a la delegation Finances
// (2026-12-13).
//
// Ce que ce fichier tient :
//   - l'administrateur de SA clinique, ou le metier de l'accueil ou de la
//     caisse de cette clinique qui a la delegation Finances ; une autre
//     pharmacie est introuvable, tout autre compte refuse ;
//   - chaque consultation va au journal d'audit ;
//   - le chiffre est net des annulations et des remboursements, par mode de
//     paiement et par equipe ;
//   - du personnel : nom, poste, equipe, actif — ni telephone ni adresse ;
//   - aucune vente detaillee, aucun client : seulement des totaux.
// Lot B des parametres (2026-12-15) : les seuils de l'officine, ceux de la plateforme ici.
jest.mock('../src/services/seuils-stock-lecture', () => ({
  seuilsDe: async () => ({ seuilAlerteDefaut: 10, delaiPeremptionJours: 90 }),
}));
jest.mock('../src/config/prisma', () => ({
  prisma: {
    structureSante: { findFirst: jest.fn(), findMany: jest.fn(), findUniqueOrThrow: jest.fn() },
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    venteComptoir: { groupBy: jest.fn(), findMany: jest.fn() },
    remboursementVente: { groupBy: jest.fn(), findMany: jest.fn() },
    equipesSoins: { findUnique: jest.fn() },
    stock: { count: jest.fn(), fields: { seuilAlerte: 'seuilAlerte' } },
    lotStock: { count: jest.fn() },
    journalAudit: { create: jest.fn() },
  },
}));
jest.mock('../src/services/vente.service', () => ({ officineDe: jest.fn(), estTitulaire: jest.fn() }));

import { ForbiddenError, NotFoundError } from '../src/utils/app-error';
import { activitePharmacieQuerySchema, rapportCaisseQuerySchema } from '../src/validators/api.schemas';
import { activitePharmacieClinique, pharmaciesSuivies } from '../src/services/activite-pharmacies.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const d = (iso: string) => new Date(iso);
const qui = (role: string) => ({ userId: 'u-adm', role, sessionId: 's' }) as never;
const MAINTENANT = d('2026-12-05T10:00:00Z');
const ADMIN = { role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' }, metier: null };
const CAISSE_FINANCES = { role: 'CAISSIER', idStructure: 'cl-1', structure: { type: 'CLINIQUE' }, metier: { actif: true, permissions: ['CAISSE_ENCAISSER', 'GESTION_FINANCES'] } };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue(ADMIN);
  prisma.structureSante.findFirst.mockResolvedValue({ id: 'ph-1' });
  prisma.structureSante.findUniqueOrThrow.mockResolvedValue({ id: 'ph-1', nom: 'Pharmacie du CHU' });
  prisma.venteComptoir.groupBy.mockResolvedValue([
    { statut: 'PAYEE', modePaiement: 'ESPECES', _sum: { montantNetGnf: 100_000, montantPatientGnf: 100_000 }, _count: 4 },
    { statut: 'PAYEE', modePaiement: 'ORANGE_MONEY', _sum: { montantNetGnf: 50_000, montantPatientGnf: 30_000 }, _count: 1 },
    { statut: 'ANNULEE', modePaiement: 'ESPECES', _sum: { montantNetGnf: 20_000, montantPatientGnf: 20_000 }, _count: 2 },
  ]);
  prisma.remboursementVente.groupBy.mockResolvedValue([{ modePaiement: 'ESPECES', _sum: { montantGnf: 10_000 } }]);
  prisma.venteComptoir.findMany.mockResolvedValue([
    { creeLe: d('2026-12-05T08:00:00Z'), montantNetGnf: 100_000 },
    { creeLe: d('2026-12-05T03:00:00Z'), montantNetGnf: 50_000 },
  ]);
  prisma.remboursementVente.findMany.mockResolvedValue([{ creeLe: d('2026-12-05T09:00:00Z'), montantGnf: 10_000 }]);
  prisma.equipesSoins.findUnique.mockResolvedValue(null);
  prisma.utilisateur.findMany.mockResolvedValue([
    { id: 'a1', prenom: 'Awa', nom: 'Bah', estActif: true, pharmacienProfile: { roleOfficine: 'TITULAIRE', equipe: null } },
    { id: 'a2', prenom: 'Sory', nom: 'Camara', estActif: false, pharmacienProfile: { roleOfficine: 'CAISSIER', equipe: 'NUIT' } },
  ]);
  prisma.stock.count.mockResolvedValue(3);
  prisma.lotStock.count.mockResolvedValue(5);
});

describe('l activite d une pharmacie de la clinique', () => {
  it('des totaux nets, par mode et par equipe', async () => {
    const v = await activitePharmacieClinique(qui('ADMIN_STRUCTURE'), 'ph-1', 'JOUR', MAINTENANT);
    expect(v.pharmacie).toEqual({ id: 'ph-1', nom: 'Pharmacie du CHU' });
    expect(v.chiffreAffairesGnf).toBe(140_000);
    expect(v.montantRembourseGnf).toBe(10_000);
    expect(v.nombreVentesPayees).toBe(5);
    expect(v.nombreVentesAnnulees).toBe(2);
    expect(v.encaissementsParMode).toEqual([
      { modePaiement: 'ESPECES', montantGnf: 90_000, nombre: 4 },
      { modePaiement: 'ORANGE_MONEY', montantGnf: 30_000, nombre: 1 },
    ]);
    expect(v.parEquipe).toEqual([
      { equipe: 'JOUR', chiffreAffairesGnf: 90_000, nombreVentesPayees: 1 },
      { equipe: 'NUIT', chiffreAffairesGnf: 50_000, nombreVentesPayees: 1 },
    ]);
    expect(v.nombreRuptures).toBe(3);
    expect(v.lotsAPerimer).toBe(5);
  });

  it('la periode : le jour, le mois, l annee', async () => {
    const v = await activitePharmacieClinique(qui('ADMIN_STRUCTURE'), 'ph-1', 'MOIS', MAINTENANT);
    expect(prisma.venteComptoir.groupBy.mock.calls[0][0].where).toMatchObject({ idStructure: 'ph-1' });
    const { gte, lt } = prisma.venteComptoir.groupBy.mock.calls[0][0].where.creeLe;
    expect(gte.getDate()).toBe(1);
    expect(lt.getMonth()).toBe((gte.getMonth() + 1) % 12);
    expect(v.periode).toBe('MOIS');
  });

  it('2026-12-15 : la semaine et le semestre ; le schema les accepte', async () => {
    const v = await activitePharmacieClinique(qui('ADMIN_STRUCTURE'), 'ph-1', 'SEMAINE', MAINTENANT);
    const { gte, lt } = prisma.venteComptoir.groupBy.mock.calls[0][0].where.creeLe;
    expect(gte.getDay()).toBe(1);
    expect((lt.getTime() - gte.getTime()) / 86_400_000).toBeCloseTo(7, 0);
    expect(v.periode).toBe('SEMAINE');
    expect(activitePharmacieQuerySchema.parse({ periode: 'SEMESTRE' }).periode).toBe('SEMESTRE');
    expect(rapportCaisseQuerySchema.parse({ periode: 'SEMAINE' }).periode).toBe('SEMAINE');
    expect(activitePharmacieQuerySchema.safeParse({ periode: 'DECENNIE' }).success).toBe(false);
  });

  it('le personnel : nom, poste, equipe, actif ; rien d autre', async () => {
    const v = await activitePharmacieClinique(qui('ADMIN_STRUCTURE'), 'ph-1', 'JOUR', MAINTENANT);
    expect(v.personnel).toEqual([
      { id: 'a1', prenom: 'Awa', nom: 'Bah', estActif: true, roleOfficine: 'TITULAIRE', equipe: null },
      { id: 'a2', prenom: 'Sory', nom: 'Camara', estActif: false, roleOfficine: 'CAISSIER', equipe: 'NUIT' },
    ]);
    const select = prisma.utilisateur.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('telephone');
    expect(select).not.toHaveProperty('email');
    expect(prisma.utilisateur.findMany.mock.calls[0][0].where).toMatchObject({ idStructure: 'ph-1', supprimeLe: null });
  });

  it('ni vente detaillee ni client dans la reponse', async () => {
    const v = await activitePharmacieClinique(qui('ADMIN_STRUCTURE'), 'ph-1', 'JOUR', MAINTENANT);
    const texte = JSON.stringify(v);
    expect(texte).not.toMatch(/idVente|idClient|ordonnance|lignes|telephone|email/i);
  });

  it('l administrateur de SA clinique ; chaque lecture au journal', async () => {
    await activitePharmacieClinique(qui('ADMIN_STRUCTURE'), 'ph-1', 'JOUR', MAINTENANT);
    expect(prisma.structureSante.findFirst).toHaveBeenCalledWith({
      where: { id: 'ph-1', idStructureParente: 'cl-1', type: 'PHARMACIE' }, select: { id: true },
    });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({
      data: {
        action: 'ACTIVITE_PHARMACIE_CONSULTEE', ressource: 'pharmacie', idRessource: 'ph-1', idUtilisateur: 'u-adm',
        metadonnees: { periode: 'JOUR', delegue: false },
      },
    });

    prisma.structureSante.findFirst.mockResolvedValue(null);
    await expect(activitePharmacieClinique(qui('ADMIN_STRUCTURE'), 'ph-autre', 'JOUR')).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.venteComptoir.groupBy).toHaveBeenCalledTimes(1);
    expect(prisma.journalAudit.create).toHaveBeenCalledTimes(1);
  });

  it('le metier qui a la delegation Finances lit aussi, en lecture seule (2026-12-13)', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(CAISSE_FINANCES);
    const v = await activitePharmacieClinique(qui('CAISSIER'), 'ph-1', 'MOIS', MAINTENANT);
    expect(v.pharmacie).toEqual({ id: 'ph-1', nom: 'Pharmacie du CHU' });
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees).toEqual({ periode: 'MOIS', delegue: true });
  });

  it('sans la delegation, ou un autre metier : refuse, rien n est lu', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ ...CAISSE_FINANCES, metier: { actif: true, permissions: ['CAISSE_ENCAISSER'] } });
    await expect(activitePharmacieClinique(qui('CAISSIER'), 'ph-1', 'JOUR')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.utilisateur.findUnique.mockResolvedValue({ ...CAISSE_FINANCES, metier: { actif: false, permissions: ['GESTION_FINANCES'] } });
    await expect(activitePharmacieClinique(qui('CAISSIER'), 'ph-1', 'JOUR')).rejects.toBeInstanceOf(ForbiddenError);
    prisma.utilisateur.findUnique.mockResolvedValue({ ...CAISSE_FINANCES, role: 'MEDECIN' });
    await expect(activitePharmacieClinique(qui('MEDECIN'), 'ph-1', 'JOUR')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.structureSante.findFirst).not.toHaveBeenCalled();
    expect(prisma.venteComptoir.groupBy).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });
});

describe('la liste des pharmacies de la clinique, cote finances', () => {
  it('les pharmacies rattachees a la clinique de l appelant : un nom, rien d autre', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue(CAISSE_FINANCES);
    prisma.structureSante.findMany.mockResolvedValue([{ id: 'ph-1', nom: 'Pharmacie du CHU' }]);
    expect(await pharmaciesSuivies(qui('CAISSIER'))).toEqual([{ id: 'ph-1', nom: 'Pharmacie du CHU' }]);
    expect(prisma.structureSante.findMany).toHaveBeenCalledWith({
      where: { idStructureParente: 'cl-1', type: 'PHARMACIE' }, select: { id: true, nom: true }, orderBy: { nom: 'asc' },
    });
  });
});
