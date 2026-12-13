// Les equipes de jour et de nuit d'une pharmacie (2026-12-05).
//
// Ce que ce fichier tient :
//   - une vente compte pour l'equipe de l'heure ou elle est faite, un
//     remboursement pour celle de l'heure ou il est rendu ; un operateur ne
//     voit que ses propres ventes ;
//   - le tableau de bord : la garde en cours jusqu'a maintenant, et la
//     precedente ;
//   - une session de caisse ouverte pendant une garde terminee est a cloturer ;
//   - les heures : le titulaire les fixe, pharmacie independante ou
//     rattachee (2026-12-13), et chaque changement va au journal ;
//     l'administrateur de SA clinique les lit seulement ;
//   - l'equipe d'un agent : jour, nuit, ou les deux.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    venteComptoir: { findMany: jest.fn(), aggregate: jest.fn() },
    remboursementVente: { findMany: jest.fn(), aggregate: jest.fn() },
    equipesSoins: { findUnique: jest.fn(), upsert: jest.fn() },
    structureSante: { findUnique: jest.fn(), findFirst: jest.fn() },
    utilisateur: { findUnique: jest.fn(), findFirst: jest.fn() },
    pharmacienProfile: { update: jest.fn() },
    journalAudit: { create: jest.fn() },
  },
}));
jest.mock('../src/services/vente.service', () => ({ officineDe: jest.fn(async () => 'ph-1'), estTitulaire: jest.fn(async () => true) }));

import { ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';
import { chiffreParEquipe, chiffresDesGardes, etatGardeSession } from '../src/services/chiffre-equipes.service';
import {
  enregistrerEquipesOfficine, lireEquipesOfficine, lireEquipesPharmacieClinique,
} from '../src/services/equipes-officine.service';
import { estTitulaire } from '../src/services/vente.service';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };
const d = (iso: string) => new Date(iso);
const qui = (role: string, userId = 'u-1') => ({ userId, role, sessionId: 's' }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  prisma.equipesSoins.findUnique.mockResolvedValue(null);
  prisma.venteComptoir.findMany.mockResolvedValue([]);
  prisma.remboursementVente.findMany.mockResolvedValue([]);
  prisma.structureSante.findUnique.mockResolvedValue({ idStructureParente: null });
  (estTitulaire as M).mockResolvedValue(true);
});

describe('le chiffre de chaque equipe', () => {
  it('selon l heure de la vente ; un remboursement compte pour l equipe qui le rend', async () => {
    prisma.venteComptoir.findMany.mockResolvedValue([
      { creeLe: d('2026-12-05T10:00:00Z'), montantNetGnf: 50_000 },
      { creeLe: d('2026-12-05T18:59:00Z'), montantNetGnf: 20_000 },
      { creeLe: d('2026-12-05T19:00:00Z'), montantNetGnf: 30_000 },
      { creeLe: d('2026-12-05T03:00:00Z'), montantNetGnf: 15_000 },
    ]);
    prisma.remboursementVente.findMany.mockResolvedValue([{ creeLe: d('2026-12-05T22:00:00Z'), montantGnf: 5_000 }]);
    expect(await chiffreParEquipe('ph-1', d('2026-12-05T00:00:00Z'), d('2026-12-06T00:00:00Z'))).toEqual([
      { equipe: 'JOUR', chiffreAffairesGnf: 70_000, nombreVentesPayees: 2 },
      { equipe: 'NUIT', chiffreAffairesGnf: 40_000, nombreVentesPayees: 2 },
    ]);
    expect(prisma.venteComptoir.findMany.mock.calls[0][0].where).toEqual({
      idStructure: 'ph-1', statut: 'PAYEE', creeLe: { gte: d('2026-12-05T00:00:00Z'), lt: d('2026-12-06T00:00:00Z') },
    });
  });

  it('aux heures de la pharmacie', async () => {
    prisma.equipesSoins.findUnique.mockResolvedValue({ debutJour: 8, debutNuit: 20 });
    prisma.venteComptoir.findMany.mockResolvedValue([{ creeLe: d('2026-12-05T07:30:00Z'), montantNetGnf: 10_000 }]);
    const [jour, nuit] = await chiffreParEquipe('ph-1', d('2026-12-05T00:00:00Z'), d('2026-12-06T00:00:00Z'));
    expect(jour!.nombreVentesPayees).toBe(0);
    expect(nuit!.chiffreAffairesGnf).toBe(10_000);
  });

  it('un operateur : ses propres ventes et remboursements', async () => {
    await chiffreParEquipe('ph-1', d('2026-12-05T00:00:00Z'), d('2026-12-06T00:00:00Z'), 'u-caisse');
    expect(prisma.venteComptoir.findMany.mock.calls[0][0].where.idVendeur).toBe('u-caisse');
    expect(prisma.remboursementVente.findMany.mock.calls[0][0].where.idAuteur).toBe('u-caisse');
  });
});

describe('le tableau de bord', () => {
  it('la garde en cours jusqu a maintenant, et la precedente', async () => {
    prisma.venteComptoir.aggregate.mockResolvedValueOnce({ _sum: { montantNetGnf: 90_000 }, _count: 4 })
      .mockResolvedValueOnce({ _sum: { montantNetGnf: 300_000 }, _count: 12 });
    prisma.remboursementVente.aggregate.mockResolvedValueOnce({ _sum: { montantGnf: 10_000 } })
      .mockResolvedValueOnce({ _sum: { montantGnf: null } });
    const maintenant = d('2026-12-05T09:30:00Z');
    const v = await chiffresDesGardes('ph-1', maintenant);
    expect(v.gardeEnCours).toEqual({ equipe: 'JOUR', debut: '2026-12-05T07:00:00.000Z', fin: '2026-12-05T19:00:00.000Z', chiffreGnf: 80_000, nombreVentes: 4 });
    expect(v.gardePrecedente).toEqual({ equipe: 'NUIT', debut: '2026-12-04T19:00:00.000Z', fin: '2026-12-05T07:00:00.000Z', chiffreGnf: 300_000, nombreVentes: 12 });
    expect(prisma.venteComptoir.aggregate.mock.calls[0][0].where.creeLe).toEqual({ gte: d('2026-12-05T07:00:00Z'), lt: d('2026-12-05T09:30:00.001Z') });
    expect(prisma.venteComptoir.aggregate.mock.calls[1][0].where.creeLe).toEqual({ gte: d('2026-12-04T19:00:00Z'), lt: d('2026-12-05T07:00:00Z') });
  });
});

describe('la session de caisse au changement d equipe', () => {
  it('ouverte le jour, a cloturer des 19 h', async () => {
    expect(await etatGardeSession('ph-1', d('2026-12-05T08:00:00Z'), d('2026-12-05T18:30:00Z')))
      .toEqual({ aCloturer: false, finGarde: '2026-12-05T19:00:00.000Z' });
    expect((await etatGardeSession('ph-1', d('2026-12-05T08:00:00Z'), d('2026-12-05T19:05:00Z'))).aCloturer).toBe(true);
  });

  it('ouverte la nuit, a cloturer le matin', async () => {
    expect(await etatGardeSession('ph-1', d('2026-12-05T20:00:00Z'), d('2026-12-06T06:00:00Z')))
      .toEqual({ aCloturer: false, finGarde: '2026-12-06T07:00:00.000Z' });
  });
});

describe('qui fixe les heures', () => {
  it('le titulaire d une officine independante ; le changement va au journal', async () => {
    const v = await lireEquipesOfficine(qui('PHARMACIEN'), d('2026-12-05T10:00:00Z'));
    expect(v).toMatchObject({ debutJour: 7, debutNuit: 19, modifiable: true });
    await enregistrerEquipesOfficine(qui('PHARMACIEN', 'u-tit'), { debutJour: 8, debutNuit: 20 });
    expect(prisma.equipesSoins.upsert).toHaveBeenCalledWith({
      where: { idStructure: 'ph-1' },
      create: { idStructure: 'ph-1', debutJour: 8, debutNuit: 20, idModifiePar: 'u-tit' },
      update: { debutJour: 8, debutNuit: 20, idModifiePar: 'u-tit' },
    });
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({
      data: {
        action: 'EQUIPES_PHARMACIE_MODIFIEES', ressource: 'equipes_soins', idRessource: 'ph-1', idUtilisateur: 'u-tit',
        metadonnees: { avant: { debutJour: 7, debutNuit: 19 }, apres: { debutJour: 8, debutNuit: 20 } },
      },
    });
  });

  it('pas un autre agent ; le jour avant la nuit', async () => {
    (estTitulaire as M).mockResolvedValue(false);
    expect((await lireEquipesOfficine(qui('PHARMACIEN'))).modifiable).toBe(false);
    await expect(enregistrerEquipesOfficine(qui('PHARMACIEN'), { debutJour: 8, debutNuit: 20 })).rejects.toBeInstanceOf(ForbiddenError);
    (estTitulaire as M).mockResolvedValue(true);
    await expect(enregistrerEquipesOfficine(qui('PHARMACIEN'), { debutJour: 20, debutNuit: 8 })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.equipesSoins.upsert).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });

  it('pharmacie rattachee : son titulaire fixe aussi les heures (2026-12-13)', async () => {
    prisma.structureSante.findUnique.mockResolvedValue({ idStructureParente: 'cl-1' });
    prisma.equipesSoins.findUnique.mockResolvedValue({ debutJour: 6, debutNuit: 18 });
    expect((await lireEquipesOfficine(qui('PHARMACIEN'))).modifiable).toBe(true);
    await enregistrerEquipesOfficine(qui('PHARMACIEN', 'u-tit'), { debutJour: 8, debutNuit: 20 });
    expect(prisma.equipesSoins.upsert.mock.calls[0][0].update).toEqual({ debutJour: 8, debutNuit: 20, idModifiePar: 'u-tit' });
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees).toEqual({
      avant: { debutJour: 6, debutNuit: 18 }, apres: { debutJour: 8, debutNuit: 20 },
    });
  });

  it('l administrateur de SA clinique lit les heures en vigueur, sans les changer', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ idStructure: 'cl-1' });
    prisma.structureSante.findFirst.mockResolvedValue({ id: 'ph-1' });
    prisma.equipesSoins.findUnique.mockResolvedValue({ debutJour: 8, debutNuit: 20 });
    const v = await lireEquipesPharmacieClinique(qui('ADMIN_STRUCTURE', 'u-adm'), 'ph-1', d('2026-12-05T10:00:00Z'));
    expect(v).toMatchObject({ debutJour: 8, debutNuit: 20, modifiable: false });
    expect(prisma.structureSante.findFirst).toHaveBeenCalledWith({
      where: { id: 'ph-1', idStructureParente: 'cl-1', type: 'PHARMACIE' }, select: { id: true },
    });

    prisma.structureSante.findFirst.mockResolvedValue(null);
    await expect(lireEquipesPharmacieClinique(qui('ADMIN_STRUCTURE', 'u-adm'), 'ph-autre')).rejects.toBeInstanceOf(NotFoundError);
    await expect(lireEquipesPharmacieClinique(qui('MEDECIN'), 'ph-1')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.equipesSoins.upsert).not.toHaveBeenCalled();
  });
});
