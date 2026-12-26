// La pharmacie alternative (EF-07-06, 2026-11-29).
//
// Ce que ce fichier tient :
//   - seulement pour une commande « sans pharmacie » ;
//   - le patient ou son prescripteur, personne d'autre ;
//   - les officines qui ont tout, les plus proches d'abord, trois au plus ;
//   - une partenaire qui a dit « je n'ai pas tout » n'est pas proposee
//     comme complete, quel que soit son stock declare ;
//   - a defaut, la paire la plus proche qui a tout a elle deux ;
//   - seulement ce qui reste a servir, et seulement des officines actives.
jest.mock('../src/config/prisma', () => ({
  prisma: { commande: { findUnique: jest.fn() }, stock: { findMany: jest.fn() }, gardePharmacie: { findMany: jest.fn(async () => []) } },
}));

import { MAX_COMPLETES, pharmaciesAlternatives, proximite } from '../src/services/pharmacie-alternative.service';
import { ForbiddenError, NotFoundError } from '../src/utils/app-error';
import type { JwtPayload } from '../src/types/auth.types';

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as {
  prisma: { commande: { findUnique: M }; stock: { findMany: M }; gardePharmacie: { findMany: M } };
};

const patient = { userId: 'u-pat', role: 'PATIENT', sessionId: 's' } as JwtPayload;

function commande(sur: Record<string, unknown> = {}) {
  return {
    statut: 'SANS_PHARMACIE',
    prefectureRecherche: 'Conakry', communeRecherche: 'Ratoma', quartierRecherche: 'Kipé',
    reponses: [],
    ordonnance: {
      signePar: 'med-1',
      consultation: { idMedecinValideur: 'med-1', patient: { idUtilisateur: 'u-pat' } },
      lignes: [
        { idMedicament: 'doli', medicament: { libelle: 'Doliprane 500 mg' } },
        { idMedicament: 'amox', medicament: { libelle: 'Amoxicilline 500 mg' } },
      ],
    },
    ...sur,
  };
}

function officine(id: string, prefecture: string, commune: string | null, quartier: string | null) {
  return { id, nom: `Pharmacie ${id}`, prefecture, commune, quartier, telephone: '620000000', horaires: null };
}
const stock = (idMedicament: string, o: ReturnType<typeof officine>) => ({ idMedicament, structure: o });

const KIPE = officine('kipe', 'Conakry', 'Ratoma', 'Kipé');
const RATOMA = officine('ratoma', 'Conakry', 'Ratoma', 'Taouyah');
const KALOUM = officine('kaloum', 'Conakry', 'Kaloum', 'Almamya');
const KINDIA = officine('kindia', 'Kindia', 'Kindia', 'Centre');

beforeEach(() => {
  jest.clearAllMocks();
  prisma.commande.findUnique.mockResolvedValue(commande());
  prisma.stock.findMany.mockResolvedValue([]);
});

describe('proximite', () => {
  it('quartier, commune, prefecture, puis le pays ; sans accent ni casse', () => {
    const lieu = { prefecture: 'Conakry', commune: 'Ratoma', quartier: 'Kipé' };
    expect(proximite(KIPE, lieu)).toBe('QUARTIER');
    expect(proximite({ ...KIPE, quartier: 'kipé ' }, lieu)).toBe('QUARTIER');
    expect(proximite(RATOMA, lieu)).toBe('COMMUNE');
    expect(proximite(KALOUM, lieu)).toBe('PREFECTURE');
    expect(proximite(KINDIA, lieu)).toBe('PAYS');
  });
});

describe('qui, et quand', () => {
  it('une commande inconnue', async () => {
    prisma.commande.findUnique.mockResolvedValue(null);
    await expect(pharmaciesAlternatives(patient, 'cm-1')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('le patient et son prescripteur ; pas un autre', async () => {
    await expect(pharmaciesAlternatives({ ...patient, userId: 'med-1', role: 'MEDECIN' } as JwtPayload, 'cm-1')).resolves.toBeDefined();
    await expect(pharmaciesAlternatives({ ...patient, userId: 'u-autre' }, 'cm-1')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('rien tant qu une pharmacie sert la commande', async () => {
    prisma.commande.findUnique.mockResolvedValue(commande({ statut: 'PRISE_EN_CHARGE' }));
    expect(await pharmaciesAlternatives(patient, 'cm-1')).toEqual({ produits: [], completes: [], paires: [] });
    expect(prisma.stock.findMany).not.toHaveBeenCalled();
  });

  it('cherche seulement ce qui reste a servir, en rayon, dans des officines actives', async () => {
    await pharmaciesAlternatives(patient, 'cm-1');
    const ou = prisma.stock.findMany.mock.calls[0][0].where;
    expect(ou.idMedicament).toEqual({ in: ['doli', 'amox'] });
    expect(ou.quantite).toEqual({ gt: 0 });
    expect(ou.structure).toEqual({ type: 'PHARMACIE', estActive: true });
  });
});

describe('les officines qui ont tout', () => {
  it('les plus proches d abord, avec ce qu elles ont', async () => {
    prisma.stock.findMany.mockResolvedValue([
      stock('doli', KINDIA), stock('amox', KINDIA),
      stock('doli', KALOUM), stock('amox', KALOUM),
      stock('doli', KIPE), stock('amox', KIPE),
    ]);
    const r = await pharmaciesAlternatives(patient, 'cm-1');
    expect(r.completes.map((c) => [c.id, c.proximite])).toEqual([['kipe', 'QUARTIER'], ['kaloum', 'PREFECTURE'], ['kindia', 'PAYS']]);
    expect(r.completes[0]!.produits).toEqual(['Doliprane 500 mg', 'Amoxicilline 500 mg']);
    expect(r.paires).toEqual([]);
  });

  it('A2 : une officine de garde passe devant, meme plus loin, et se dit ouverte', async () => {
    prisma.stock.findMany.mockResolvedValue([
      stock('doli', KALOUM), stock('amox', KALOUM),
      stock('doli', KIPE), stock('amox', KIPE),
    ]);
    const fin = new Date(Date.now() + 6 * 3_600_000);
    prisma.gardePharmacie.findMany.mockResolvedValueOnce([{ idStructure: 'kaloum', fin }]);
    const r = await pharmaciesAlternatives(patient, 'cm-1');
    expect(r.completes.map((c) => c.id)).toEqual(['kaloum', 'kipe']);
    expect(r.completes[0]!.ouverture).toMatchObject({ ouvert: true, garde: { fin: fin.toISOString() } });
    expect(r.completes[1]!.ouverture.garde).toBeUndefined();
  });

  it(`${MAX_COMPLETES} au plus`, async () => {
    const quatre = ['a', 'b', 'c', 'd'].map((id) => officine(id, 'Conakry', 'Ratoma', 'Kipé'));
    prisma.stock.findMany.mockResolvedValue(quatre.flatMap((o) => [stock('doli', o), stock('amox', o)]));
    expect((await pharmaciesAlternatives(patient, 'cm-1')).completes).toHaveLength(MAX_COMPLETES);
  });

  it('une partenaire qui a dit « je n ai pas tout » n est pas proposee comme complete', async () => {
    prisma.commande.findUnique.mockResolvedValue(commande({ reponses: [{ idStructure: 'kipe', aTousLesProduits: false }] }));
    prisma.stock.findMany.mockResolvedValue([stock('doli', KIPE), stock('amox', KIPE), stock('doli', KALOUM), stock('amox', KALOUM)]);
    expect((await pharmaciesAlternatives(patient, 'cm-1')).completes.map((c) => c.id)).toEqual(['kaloum']);
  });
});

describe('a defaut, deux officines', () => {
  it('la paire la plus proche qui, a elles deux, a tout', async () => {
    prisma.stock.findMany.mockResolvedValue([
      stock('doli', KIPE), stock('amox', RATOMA),
      stock('doli', KINDIA), stock('amox', KALOUM),
    ]);
    const r = await pharmaciesAlternatives(patient, 'cm-1');
    expect(r.completes).toEqual([]);
    expect(r.paires[0]!.pharmacies.map((p) => p.id)).toEqual(['kipe', 'ratoma']);
    expect(r.paires[0]!.pharmacies[0]!.produits).toEqual(['Doliprane 500 mg']);
  });

  it('personne n a rien : ni complete, ni paire', async () => {
    const r = await pharmaciesAlternatives(patient, 'cm-1');
    expect(r).toEqual({ produits: [{ id: 'doli', libelle: 'Doliprane 500 mg' }, { id: 'amox', libelle: 'Amoxicilline 500 mg' }], completes: [], paires: [] });
  });
});
