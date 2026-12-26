// Les seuils du stock d'une pharmacie (lot B des parametres, 2026-12-15).
import { definirSeuilsOfficine, lireSeuilsOfficine } from '../src/services/seuils-stock.service';
import { delaiPeremptionPlateforme, seuilsDe } from '../src/services/seuils-stock-lecture';
import { seuilsStockSchema } from '../src/validators/api.schemas';
import { ForbiddenError, ValidationError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma: Record<string, unknown> = {
    seuilsStock: { findUnique: jest.fn(), upsert: jest.fn() },
    stock: { count: jest.fn(), updateMany: jest.fn() },
    journalAudit: { create: jest.fn() },
  };
  prisma['$transaction'] = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(prisma));
  return { prisma };
});
jest.mock('../src/services/vente.service', () => ({
  officineDe: jest.fn().mockResolvedValue('ph-1'),
  estTitulaire: jest.fn(),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: {
    seuilsStock: { findUnique: M; upsert: M };
    stock: { count: M; updateMany: M };
    journalAudit: { create: M };
  };
};
const vente = jest.requireMock('../src/services/vente.service') as { estTitulaire: M };
const TITULAIRE = { userId: 'tit-1', role: 'PHARMACIEN' } as never;

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env['STOCK_PEREMPTION_ALERTE_JOURS'];
  prisma.seuilsStock.findUnique.mockResolvedValue(null);
  prisma.stock.count.mockResolvedValue(42);
  prisma.stock.updateMany.mockResolvedValue({ count: 42 });
  vente.estTitulaire.mockResolvedValue(true);
});

describe('les seuils d une structure', () => {
  it('sans reglage : 10, et le delai de la plateforme', async () => {
    expect(await seuilsDe('ph-1')).toEqual({ seuilAlerteDefaut: 10, delaiPeremptionJours: 90, margeDefautPct: 15 });
    process.env['STOCK_PEREMPTION_ALERTE_JOURS'] = '60';
    expect(delaiPeremptionPlateforme()).toBe(60);
    process.env['STOCK_PEREMPTION_ALERTE_JOURS'] = 'n importe quoi';
    expect(delaiPeremptionPlateforme()).toBe(90);
  });

  it('avec un reglage : celui de l officine', async () => {
    prisma.seuilsStock.findUnique.mockResolvedValue({ seuilAlerteDefaut: 5, delaiPeremptionJours: 30, margeDefautPct: 25 });
    expect(await seuilsDe('ph-1')).toEqual({ seuilAlerteDefaut: 5, delaiPeremptionJours: 30, margeDefautPct: 25 });
  });
});

describe('le titulaire fixe ses seuils', () => {
  it('toute l equipe les lit ; seul le titulaire peut les changer', async () => {
    vente.estTitulaire.mockResolvedValue(false);
    expect(await lireSeuilsOfficine(TITULAIRE)).toEqual({ seuilAlerteDefaut: 10, delaiPeremptionJours: 90, margeDefautPct: 15, nbProduits: 42, modifiable: false });
    await expect(definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 5, delaiPeremptionJours: 30 })).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.seuilsStock.upsert).not.toHaveBeenCalled();
  });

  it('enregistre, sans toucher aux produits, et le note au journal d audit', async () => {
    await definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 5, delaiPeremptionJours: 30 });
    expect(prisma.seuilsStock.upsert).toHaveBeenCalledWith({
      where: { idStructure: 'ph-1' },
      create: { idStructure: 'ph-1', seuilAlerteDefaut: 5, delaiPeremptionJours: 30, margeDefautPct: 15, idModifiePar: 'tit-1' },
      update: { seuilAlerteDefaut: 5, delaiPeremptionJours: 30, margeDefautPct: 15, idModifiePar: 'tit-1' },
    });
    expect(prisma.stock.updateMany).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: 'SEUILS_STOCK_MODIFIES', idRessource: 'ph-1', idUtilisateur: 'tit-1',
      metadonnees: { avant: { seuilAlerteDefaut: 10, delaiPeremptionJours: 90, margeDefautPct: 15 }, apres: { seuilAlerteDefaut: 5, delaiPeremptionJours: 30, margeDefautPct: 15 }, produitsMisAJour: 0 },
    }) });
  });

  it('applique le seuil a tout le stock de l officine, et a lui seul, si on le demande', async () => {
    await definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 5, delaiPeremptionJours: 90, appliquerAuxProduits: true });
    expect(prisma.stock.updateMany).toHaveBeenCalledWith({ where: { idStructure: 'ph-1' }, data: { seuilAlerte: 5 } });
    expect(prisma.journalAudit.create.mock.calls[0][0].data.metadonnees.produitsMisAJour).toBe(42);
  });

  it('rien de change : rien d ecrit', async () => {
    await definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 10, delaiPeremptionJours: 90 });
    expect(prisma.seuilsStock.upsert).not.toHaveBeenCalled();
    expect(prisma.journalAudit.create).not.toHaveBeenCalled();
  });

  // 2026-12-26 : la marge par defaut est celle de l'officine.
  it('change la marge par defaut seule, et refuse une marge hors bornes', async () => {
    await definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 10, delaiPeremptionJours: 90, margeDefautPct: 25 });
    expect(prisma.seuilsStock.upsert.mock.calls[0][0].update).toMatchObject({ margeDefautPct: 25 });
    await expect(definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 10, delaiPeremptionJours: 90, margeDefautPct: 250 })).rejects.toBeInstanceOf(ValidationError);
  });

  it('refuse des valeurs hors bornes', async () => {
    await expect(definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: -1, delaiPeremptionJours: 30 })).rejects.toBeInstanceOf(ValidationError);
    await expect(definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 5, delaiPeremptionJours: 3 })).rejects.toBeInstanceOf(ValidationError);
    await expect(definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 5, delaiPeremptionJours: 400 })).rejects.toBeInstanceOf(ValidationError);
    await expect(definirSeuilsOfficine(TITULAIRE, { seuilAlerteDefaut: 2.5, delaiPeremptionJours: 30 })).rejects.toBeInstanceOf(ValidationError);
    expect(prisma.seuilsStock.upsert).not.toHaveBeenCalled();
  });

  it('le schema de la route : pas de champ en trop', () => {
    expect(seuilsStockSchema.safeParse({ seuilAlerteDefaut: 5, delaiPeremptionJours: 30 }).success).toBe(true);
    expect(seuilsStockSchema.safeParse({ seuilAlerteDefaut: 5, delaiPeremptionJours: 30, idStructure: 'x' }).success).toBe(false);
    expect(seuilsStockSchema.safeParse({ seuilAlerteDefaut: 5, delaiPeremptionJours: 1000 }).success).toBe(false);
  });
});
