// Les rayons de l'officine et le rangement de chaque produit (2026-11-23).
//
// Ce que ce fichier tient :
//   - a la premiere visite, l'officine recoit une liste de depart, famille par
//     famille ; jamais deux fois ;
//   - un rayon n'existe qu'une fois par famille, accents et casse confondus ;
//   - une officine ne touche ni aux rayons ni au stock d'une autre ;
//   - un produit ne se range que dans un rayon de sa famille ;
//   - un emplacement vide s'efface, au lieu de rester une chaine vide.
jest.mock('../src/config/prisma', () => ({
  prisma: {
    rayonOfficine: {
      count: jest.fn(), createMany: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(),
      create: jest.fn(), update: jest.fn(), deleteMany: jest.fn(),
    },
    stock: { findFirst: jest.fn(), update: jest.fn() },
  },
}));
jest.mock('../src/services/pharmacien.service', () => ({
  getPharmacienAvecStructure: jest.fn().mockResolvedValue({ idStructure: 'officine-A' }),
}));

import {
  RAYONS_DE_DEPART, creerRayon, listerRayons, rangerProduit, renommerRayon, supprimerRayon,
} from '../src/services/rayons-officine.service';
import { ConflictError, NotFoundError, ValidationError } from '../src/utils/app-error';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    rayonOfficine: { count: M; createMany: M; findMany: M; findFirst: M; create: M; update: M; deleteMany: M };
    stock: { findFirst: M; update: M };
  };
};

beforeEach(() => {
  jest.clearAllMocks();
  prisma.rayonOfficine.findMany.mockResolvedValue([]);
});

describe('la liste de depart', () => {
  it('posee a la premiere visite, famille par famille, dans l officine de la personne', async () => {
    prisma.rayonOfficine.count.mockResolvedValue(0);
    await listerRayons('pharma-1');

    const { data, skipDuplicates } = prisma.rayonOfficine.createMany.mock.calls[0][0];
    expect(skipDuplicates).toBe(true);
    expect(data.every((r: { idStructure: string }) => r.idStructure === 'officine-A')).toBe(true);
    expect(data).toContainEqual({ idStructure: 'officine-A', categorie: 'LAIT_INFANTILE', nom: 'Laits 1er âge', ordre: 0 });
    expect(data).toContainEqual(expect.objectContaining({ categorie: 'PARAPHARMACIE', nom: 'Anti-moustiques' }));
    const total = Object.values(RAYONS_DE_DEPART).reduce((n, l) => n + l.length, 0);
    expect(data).toHaveLength(total);
  });

  it('jamais deux fois', async () => {
    prisma.rayonOfficine.count.mockResolvedValue(12);
    await listerRayons('pharma-1');
    expect(prisma.rayonOfficine.createMany).not.toHaveBeenCalled();
  });

  it('rend les rayons dans l ordre des familles, avec leur nombre de produits', async () => {
    prisma.rayonOfficine.count.mockResolvedValue(2);
    prisma.rayonOfficine.findMany.mockResolvedValue([
      { id: 'r2', nom: 'Solaires', categorie: 'COSMETIQUE', ordre: 0, _count: { stocks: 3 } },
      { id: 'r1', nom: 'Laits 1er âge', categorie: 'LAIT_INFANTILE', ordre: 0, _count: { stocks: 5 } },
    ]);
    const r = await listerRayons('pharma-1');
    expect(r.map((x) => x.id)).toEqual(['r1', 'r2']);
    expect(r[0]).toEqual({ id: 'r1', nom: 'Laits 1er âge', categorie: 'LAIT_INFANTILE', ordre: 0, produits: 5 });
  });
});

describe('organiser ses rayons', () => {
  it('un nom deja pris dans la famille est refuse, accents et casse confondus', async () => {
    prisma.rayonOfficine.findMany.mockResolvedValue([{ nom: 'Laits 1er âge' }]);
    await expect(creerRayon('pharma-1', { nom: '  laits 1ER AGE ', categorie: 'LAIT_INFANTILE' }))
      .rejects.toBeInstanceOf(ConflictError);
    expect(prisma.rayonOfficine.create).not.toHaveBeenCalled();
  });

  it('un nouveau rayon se place en dernier dans sa famille', async () => {
    prisma.rayonOfficine.findFirst.mockResolvedValue({ ordre: 4 });
    prisma.rayonOfficine.create.mockImplementation(({ data }) => Promise.resolve({ id: 'r9', ...data }));
    const r = await creerRayon('pharma-1', { nom: '  Laits   sans lactose ', categorie: 'LAIT_INFANTILE' });
    expect(prisma.rayonOfficine.create.mock.calls[0][0].data).toEqual({
      idStructure: 'officine-A', categorie: 'LAIT_INFANTILE', nom: 'Laits sans lactose', ordre: 5,
    });
    expect(r.produits).toBe(0);
  });

  it("le rayon d'une autre officine est introuvable, pour le renommer comme pour le retirer", async () => {
    prisma.rayonOfficine.findFirst.mockResolvedValue(null);
    await expect(renommerRayon('pharma-1', 'r-autre', { nom: 'Bebe' })).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.rayonOfficine.findFirst.mock.calls[0][0].where).toEqual({ id: 'r-autre', idStructure: 'officine-A' });

    prisma.rayonOfficine.deleteMany.mockResolvedValue({ count: 0 });
    await expect(supprimerRayon('pharma-1', 'r-autre')).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.rayonOfficine.deleteMany).toHaveBeenCalledWith({ where: { id: 'r-autre', idStructure: 'officine-A' } });
  });

  it('refuse un nom trop court', async () => {
    await expect(creerRayon('pharma-1', { nom: ' x ', categorie: 'HYGIENE' })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('ranger un produit', () => {
  beforeEach(() => {
    prisma.stock.findFirst.mockResolvedValue({ id: 's1', medicament: { categorie: 'LAIT_INFANTILE' } });
    prisma.stock.update.mockImplementation(({ data }) => Promise.resolve({ id: 's1', ...data }));
  });

  it('dans un rayon de sa famille, avec son emplacement et le froid', async () => {
    prisma.rayonOfficine.findFirst.mockResolvedValue({ categorie: 'LAIT_INFANTILE' });
    await rangerProduit('pharma-1', 's1', { idRayon: 'r1', emplacement: '  Rayon 3,   etagere B ', conserverAuFroid: false });
    expect(prisma.stock.update.mock.calls[0][0].data).toEqual({ idRayon: 'r1', emplacement: 'Rayon 3, etagere B', conserverAuFroid: false });
  });

  it("jamais dans le rayon d'une autre famille", async () => {
    prisma.rayonOfficine.findFirst.mockResolvedValue({ categorie: 'MEDICAMENT' });
    await expect(rangerProduit('pharma-1', 's1', { idRayon: 'r-antibio' })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.stock.update).not.toHaveBeenCalled();
  });

  it("ni dans le rayon d'une autre officine, ni le stock d'une autre officine", async () => {
    prisma.rayonOfficine.findFirst.mockResolvedValue(null);
    await expect(rangerProduit('pharma-1', 's1', { idRayon: 'r-autre' })).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.rayonOfficine.findFirst.mock.calls[0][0].where).toEqual({ id: 'r-autre', idStructure: 'officine-A' });

    prisma.stock.findFirst.mockResolvedValue(null);
    await expect(rangerProduit('pharma-1', 's-autre', { conserverAuFroid: true })).rejects.toBeInstanceOf(NotFoundError);
    expect(prisma.stock.findFirst.mock.calls.at(-1)[0].where).toEqual({ id: 's-autre', idStructure: 'officine-A' });
  });

  it('un emplacement vide s efface ; sortir du rayon est permis ; un champ absent ne change pas', async () => {
    await rangerProduit('pharma-1', 's1', { idRayon: null, emplacement: '   ' });
    expect(prisma.stock.update.mock.calls[0][0].data).toEqual({ idRayon: null, emplacement: null });
    await rangerProduit('pharma-1', 's1', { conserverAuFroid: true });
    expect(prisma.stock.update.mock.calls[1][0].data).toEqual({ conserverAuFroid: true });
  });
});

describe('le code-barres de la boite (2026-11-28)', () => {
  beforeEach(() => {
    prisma.stock.update.mockImplementation(({ data }) => Promise.resolve({ id: 's1', ...data }));
  });

  it('s enregistre sur la ligne de stock quand il est libre dans l officine', async () => {
    prisma.stock.findFirst
      .mockResolvedValueOnce({ id: 's1', medicament: { categorie: 'MEDICAMENT' } })
      .mockResolvedValueOnce(null);
    await rangerProduit('pharma-1', 's1', { codeBarres: '3400930000017' });
    // Le doublon se cherche dans la meme officine, en excluant la ligne elle-meme.
    expect(prisma.stock.findFirst.mock.calls[1][0].where).toEqual({
      idStructure: 'officine-A', codeBarres: '3400930000017', NOT: { id: 's1' },
    });
    expect(prisma.stock.update.mock.calls[0][0].data).toEqual({ codeBarres: '3400930000017' });
  });

  it('est refuse quand un autre produit de l officine le porte, et le message le nomme', async () => {
    prisma.stock.findFirst
      .mockResolvedValueOnce({ id: 's1', medicament: { categorie: 'MEDICAMENT' } })
      .mockResolvedValueOnce({ medicament: { libelle: 'Doliprane 500 mg' } });
    const erreur = rangerProduit('pharma-1', 's1', { codeBarres: '3400930000017' });
    await expect(erreur).rejects.toBeInstanceOf(ConflictError);
    await expect(erreur).rejects.toThrow('Doliprane 500 mg');
    expect(prisma.stock.update).not.toHaveBeenCalled();
  });

  it('se retire avec null, sans chercher de doublon', async () => {
    prisma.stock.findFirst.mockResolvedValueOnce({ id: 's1', medicament: { categorie: 'MEDICAMENT' } });
    await rangerProduit('pharma-1', 's1', { codeBarres: null });
    expect(prisma.stock.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.stock.update.mock.calls[0][0].data).toEqual({ codeBarres: null });
  });
});
