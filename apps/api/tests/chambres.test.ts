// L'argent des cliniques, lot 6a : les chambres et les lits (2026-12-04).
//
// Ce que ce fichier tient :
//   - seul l'administrateur d'un etablissement qui a des services y touche ;
//   - les noms de categorie sont libres, mais uniques sans tenir compte des
//     majuscules ; on ne desactive pas une categorie encore utilisee ;
//   - une chambre nait avec ses lits A, B, C... ; un lit de plus prend la
//     lettre suivante ; « 101-A » se lit avec le numero de la chambre ;
//   - un lit hors service a toujours un motif ;
//   - rien ne touche a un autre etablissement.
import { Prisma } from '../src/config/generated/client/client';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn() },
    categorieChambre: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    chambre: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), count: jest.fn(), findUniqueOrThrow: jest.fn() },
    serviceHospitalier: { findFirst: jest.fn() },
    lit: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    mouvementLit: { count: jest.fn(async () => 0) },
  };
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> };

import {
  ajouterLit, cle, creerCategorie, creerChambre, modifierCategorie, modifierChambre, modifierLit,
} from '../src/services/chambres.service';

const CATEGORIE = { id: 'cat-1', nom: 'VIP', description: null, prixNuitGnf: 300000, actif: true, _count: { chambres: 0 } };
const CHAMBRE = {
  id: 'ch-1', numero: '101', genre: 'MIXTE', actif: true, service: null, categorie: { id: 'cat-1', nom: 'VIP', prixNuitGnf: 300000 },
  lits: [{ id: 'l-a', lettre: 'A', etat: 'LIBRE', motifHorsService: null, actif: true }],
};
const doublon = () => new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'x' });

beforeEach(() => {
  jest.clearAllMocks();
  prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
  prisma.categorieChambre.findFirst.mockResolvedValue({ id: 'cat-1' });
  prisma.categorieChambre.create.mockResolvedValue(CATEGORIE);
  prisma.categorieChambre.update.mockResolvedValue(CATEGORIE);
  prisma.chambre.findFirst.mockResolvedValue({ id: 'ch-1' });
  prisma.chambre.create.mockResolvedValue(CHAMBRE);
  prisma.chambre.update.mockResolvedValue(CHAMBRE);
  prisma.chambre.findUniqueOrThrow.mockResolvedValue(CHAMBRE);
  prisma.serviceHospitalier.findFirst.mockResolvedValue({ id: 'svc-1' });
});

describe('qui y touche', () => {
  it('pas un medecin, pas un poste de sante', async () => {
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ role: 'MEDECIN', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    await expect(creerCategorie('u-med', { nom: 'VIP', prixNuitGnf: 1 })).rejects.toBeInstanceOf(ForbiddenError);
    prisma.utilisateur.findUnique.mockResolvedValueOnce({ role: 'ADMIN_STRUCTURE', idStructure: 'ps-1', structure: { type: 'POSTE' } });
    await expect(creerCategorie('u-adm', { nom: 'VIP', prixNuitGnf: 1 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('les categories, nommees par l administrateur', () => {
  it('un nom libre, rendu propre, et sa cle sans majuscules', async () => {
    await creerCategorie('u-adm', { nom: '  salle   commune ', prixNuitGnf: 50000, description: '  ventilee ' });
    expect(prisma.categorieChambre.create).toHaveBeenCalledWith({
      data: { idStructure: 'cl-1', nom: 'Salle commune', nomCle: 'salle commune', description: 'ventilee', prixNuitGnf: 50000 },
      select: expect.anything(),
    });
    expect(cle(' VIP ')).toBe(cle('vip'));
  });

  it('deux fois le meme nom : refuse', async () => {
    prisma.categorieChambre.create.mockRejectedValueOnce(doublon());
    await expect(creerCategorie('u-adm', { nom: 'vip', prixNuitGnf: 300000 })).rejects.toThrow(/existe deja/);
  });

  it('un prix negatif ou a virgule : refuse', async () => {
    await expect(creerCategorie('u-adm', { nom: 'VIP', prixNuitGnf: -1 })).rejects.toBeInstanceOf(ValidationError);
    await expect(creerCategorie('u-adm', { nom: 'VIP', prixNuitGnf: 10.5 })).rejects.toBeInstanceOf(ValidationError);
  });

  it('on ne desactive pas une categorie que des chambres ouvertes utilisent', async () => {
    prisma.chambre.count.mockResolvedValueOnce(2);
    await expect(modifierCategorie('u-adm', 'cat-1', { actif: false })).rejects.toThrow(/2 chambre\(s\) ouverte\(s\)/);
    prisma.chambre.count.mockResolvedValueOnce(0);
    await modifierCategorie('u-adm', 'cat-1', { actif: false });
    expect(prisma.categorieChambre.update).toHaveBeenCalledWith({ where: { id: 'cat-1' }, data: { actif: false }, select: expect.anything() });
  });

  it('le prix change sans toucher au reste', async () => {
    await modifierCategorie('u-adm', 'cat-1', { prixNuitGnf: 350000 });
    expect(prisma.categorieChambre.update).toHaveBeenCalledWith({ where: { id: 'cat-1' }, data: { prixNuitGnf: 350000 }, select: expect.anything() });
  });

  it('pas la categorie d un autre etablissement', async () => {
    prisma.categorieChambre.findFirst.mockResolvedValueOnce(null);
    await expect(modifierCategorie('u-adm', 'cat-x', { prixNuitGnf: 1 })).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.categorieChambre.findFirst).toHaveBeenCalledWith({ where: { id: 'cat-x', idStructure: 'cl-1' }, select: { id: true } });
  });
});

describe('les chambres et leurs lits', () => {
  it('une chambre nait avec ses lits A, B, C', async () => {
    const vue = await creerChambre('u-adm', { numero: ' 101 ', idCategorie: 'cat-1', idService: 'svc-1', genre: 'FEMMES', nombreLits: 3 });
    expect(prisma.chambre.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        idStructure: 'cl-1', numero: '101', numeroCle: '101', idCategorie: 'cat-1', idService: 'svc-1', genre: 'FEMMES',
        lits: { create: [{ lettre: 'A' }, { lettre: 'B' }, { lettre: 'C' }] },
      }),
      select: expect.anything(),
    });
    expect(vue.lits[0]!.code).toBe('101-A');
  });

  it('pas de 0 ni de 27 lits ; pas de categorie desactivee ; pas de service ferme', async () => {
    await expect(creerChambre('u-adm', { numero: '1', idCategorie: 'cat-1', nombreLits: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(creerChambre('u-adm', { numero: '1', idCategorie: 'cat-1', nombreLits: 27 })).rejects.toBeInstanceOf(ValidationError);
    prisma.categorieChambre.findFirst.mockResolvedValueOnce(null);
    await expect(creerChambre('u-adm', { numero: '1', idCategorie: 'cat-x', nombreLits: 1 })).rejects.toThrow(/categorie/);
    prisma.serviceHospitalier.findFirst.mockResolvedValueOnce(null);
    await expect(creerChambre('u-adm', { numero: '1', idCategorie: 'cat-1', idService: 'svc-x', nombreLits: 1 })).rejects.toThrow(/service/);
  });

  it('deux chambres du meme numero : refuse', async () => {
    prisma.chambre.create.mockRejectedValueOnce(doublon());
    await expect(creerChambre('u-adm', { numero: '101', idCategorie: 'cat-1', nombreLits: 1 })).rejects.toBeInstanceOf(ConflictError);
  });

  it('retirer le service, changer de categorie', async () => {
    await modifierChambre('u-adm', 'ch-1', { idService: null, idCategorie: 'cat-1' });
    expect(prisma.chambre.update).toHaveBeenCalledWith({ where: { id: 'ch-1' }, data: { idService: null, idCategorie: 'cat-1' }, select: expect.anything() });
  });

  it('un lit de plus prend la premiere lettre libre', async () => {
    prisma.lit.findMany.mockResolvedValueOnce([{ lettre: 'A' }, { lettre: 'C' }]);
    await ajouterLit('u-adm', 'ch-1');
    expect(prisma.lit.create).toHaveBeenCalledWith({ data: { idChambre: 'ch-1', lettre: 'B' } });
  });

  it('pas plus de 26 lits', async () => {
    prisma.lit.findMany.mockResolvedValueOnce([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((lettre) => ({ lettre })));
    await expect(ajouterLit('u-adm', 'ch-1')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('un lit hors service', () => {
  beforeEach(() => {
    prisma.lit.findFirst.mockResolvedValue({ id: 'l-a', idChambre: 'ch-1' });
  });

  it('toujours avec un motif', async () => {
    await expect(modifierLit('u-adm', 'l-a', { etat: 'HORS_SERVICE', motif: 'x' })).rejects.toBeInstanceOf(ValidationError);
    await modifierLit('u-adm', 'l-a', { etat: 'HORS_SERVICE', motif: 'sommier casse' });
    expect(prisma.lit.update).toHaveBeenCalledWith({
      where: { id: 'l-a' },
      data: expect.objectContaining({ etat: 'HORS_SERVICE', motifHorsService: 'sommier casse', idEtatModifiePar: 'u-adm' }),
    });
  });

  it('remis en service, le motif s efface', async () => {
    await modifierLit('u-adm', 'l-a', { etat: 'LIBRE' });
    expect(prisma.lit.update).toHaveBeenCalledWith({ where: { id: 'l-a' }, data: expect.objectContaining({ etat: 'LIBRE', motifHorsService: null }) });
  });

  it('pas le lit d un autre etablissement', async () => {
    prisma.lit.findFirst.mockResolvedValueOnce(null);
    await expect(modifierLit('u-adm', 'l-x', { actif: false })).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.lit.findFirst).toHaveBeenCalledWith({ where: { id: 'l-x', chambre: { idStructure: 'cl-1' } }, select: { id: true, idChambre: true } });
  });
});
