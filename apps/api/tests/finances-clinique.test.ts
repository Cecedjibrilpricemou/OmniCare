// L'argent des cliniques, lot 4 : le tableau financier de l'administrateur (2026-12-04).
//
// Ce que ce fichier tient :
//   - les periodes se coupent en UTC (l'heure de Conakry) : la semaine
//     commence le lundi, le semestre en janvier ou en juillet ;
//   - la periode precedente est de meme nature ;
//   - le graphique a toutes ses tranches, meme a zero ;
//   - seul l'argent confirme et non annule compte ; l'attente est a part ;
//   - l'administrateur ne voit que son etablissement.
import { ForbiddenError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    encaissementVisite: { aggregate: jest.fn(), groupBy: jest.fn() },
    factureVisite: { aggregate: jest.fn() },
    ligneFactureVisite: { groupBy: jest.fn() },
    sessionCaisse: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
  };
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $queryRaw: M } };

import { bornesPeriode, financesEtablissement, periodePrecedente, tranches } from '../src/services/finances-clinique.service';

const iso = (d: Date) => d.toISOString();

describe('les periodes', () => {
  it('jour, semaine du lundi, mois, semestre, annee', () => {
    // Le jeudi 3 decembre 2026.
    expect(bornesPeriode('JOUR', '2026-12-03')).toEqual({ debut: new Date('2026-12-03T00:00:00Z'), fin: new Date('2026-12-04T00:00:00Z') });
    expect(bornesPeriode('SEMAINE', '2026-12-03')).toEqual({ debut: new Date('2026-11-30T00:00:00Z'), fin: new Date('2026-12-07T00:00:00Z') });
    expect(bornesPeriode('SEMAINE', '2026-12-06').debut).toEqual(new Date('2026-11-30T00:00:00Z')); // un dimanche
    expect(bornesPeriode('MOIS', '2026-12-03')).toEqual({ debut: new Date('2026-12-01T00:00:00Z'), fin: new Date('2027-01-01T00:00:00Z') });
    expect(bornesPeriode('SEMESTRE', '2026-03-15')).toEqual({ debut: new Date('2026-01-01T00:00:00Z'), fin: new Date('2026-07-01T00:00:00Z') });
    expect(bornesPeriode('SEMESTRE', '2026-12-03')).toEqual({ debut: new Date('2026-07-01T00:00:00Z'), fin: new Date('2027-01-01T00:00:00Z') });
    expect(bornesPeriode('ANNEE', '2026-12-03')).toEqual({ debut: new Date('2026-01-01T00:00:00Z'), fin: new Date('2027-01-01T00:00:00Z') });
  });

  it('la precedente est de meme nature', () => {
    expect(iso(periodePrecedente('MOIS', new Date('2026-03-01T00:00:00Z')).debut)).toBe('2026-02-01T00:00:00.000Z');
    expect(iso(periodePrecedente('SEMAINE', new Date('2026-11-30T00:00:00Z')).debut)).toBe('2026-11-23T00:00:00.000Z');
    expect(iso(periodePrecedente('SEMESTRE', new Date('2026-01-01T00:00:00Z')).debut)).toBe('2025-07-01T00:00:00.000Z');
  });

  it('une date invalide est refusee', () => {
    expect(() => bornesPeriode('JOUR', '2026-13-45')).toThrow(/Date invalide/);
  });

  it('les tranches : 24 heures, les jours du mois, 6 mois', () => {
    const jour = bornesPeriode('JOUR', '2026-12-03');
    expect(tranches('HEURE', jour.debut, jour.fin)).toHaveLength(24);
    const fevrier = bornesPeriode('MOIS', '2026-02-10');
    expect(tranches('JOUR', fevrier.debut, fevrier.fin)).toHaveLength(28);
    const semestre = bornesPeriode('SEMESTRE', '2026-08-01');
    expect(tranches('MOIS', semestre.debut, semestre.fin).map(iso)).toEqual([
      '2026-07-01T00:00:00.000Z', '2026-08-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z',
      '2026-10-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z',
    ]);
  });
});

describe('le tableau de l etablissement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    prisma.utilisateur.findMany.mockResolvedValue([{ id: 'u-cai', prenom: 'Fanta', nom: 'Camara' }]);
    prisma.encaissementVisite.aggregate.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
      if (where['statut'] === 'EN_ATTENTE') return { _sum: { montantGnf: 30000 } };
      if (where['annuleLe'] && (where['annuleLe'] as { not?: unknown }).not === null) return { _sum: { montantGnf: 10000 }, _count: { _all: 1 } };
      const creeLe = where['creeLe'] as { gte: Date };
      if (creeLe.gte.getTime() === new Date('2026-11-01T00:00:00Z').getTime()) return { _sum: { montantGnf: 200000 } };
      return { _sum: { montantGnf: 250000 }, _count: { _all: 3 } };
    });
    prisma.encaissementVisite.groupBy.mockImplementation(async ({ by }: { by: string[] }) => {
      if (by[0] === 'modePaiement') return [
        { modePaiement: 'ORANGE_MONEY', _sum: { montantGnf: 50000 }, _count: { _all: 1 } },
        { modePaiement: 'ESPECES', _sum: { montantGnf: 200000 }, _count: { _all: 2 } },
      ];
      if (by[0] === 'canal') return [{ canal: 'GUICHET', _sum: { montantGnf: 250000 }, _count: { _all: 3 } }];
      if (by[0] === 'idCaissier') return [
        { idCaissier: 'u-cai', _sum: { montantGnf: 200000 }, _count: { _all: 2 } },
        { idCaissier: null, _sum: { montantGnf: 50000 }, _count: { _all: 1 } },
      ];
      return [{ idSession: 'sc-1', _sum: { montantGnf: 200000 } }];
    });
    prisma.factureVisite.aggregate.mockResolvedValue({ _sum: { totalGnf: 400000, remiseGnf: 20000, payeGnf: 250000 }, _count: { _all: 4 } });
    prisma.ligneFactureVisite.groupBy.mockResolvedValue([
      { categorie: 'EXAMEN', _sum: { montantGnf: 150000 }, _count: { _all: 3 } },
      { categorie: 'CONSULTATION', _sum: { montantGnf: 250000 }, _count: { _all: 2 } },
    ]);
    prisma.$queryRaw
      .mockResolvedValueOnce([{ nombre: 2n, montant: 130000n }])
      .mockResolvedValueOnce([{ tranche: new Date('2026-12-03T00:00:00Z'), montant: 250000n }]);
    prisma.sessionCaisse.findMany.mockResolvedValue([{
      id: 'sc-1', statut: 'CLOTUREE', ouverteLe: new Date('2026-12-03T08:00:00Z'), clotureeLe: new Date('2026-12-03T18:00:00Z'),
      ecartGnf: -5000, motifEcart: 'billet manquant', utilisateur: { prenom: 'Fanta', nom: 'Camara' },
    }]);
  });

  it('rassemble l argent du mois', async () => {
    const v = await financesEtablissement('u-adm', 'MOIS', '2026-12-03');
    expect(v.dateDebut).toBe('2026-12-01T00:00:00.000Z');
    expect(v.encaisseGnf).toBe(250000);
    expect(v.nombreEncaissements).toBe(3);
    expect(v.encaissePrecedentGnf).toBe(200000);
    expect(v.enAttenteGnf).toBe(30000);
    expect(v.annulations).toEqual({ nombre: 1, montantGnf: 10000 });
    // Du plus gros au plus petit.
    expect(v.parMode.map((m) => m.modePaiement)).toEqual(['ESPECES', 'ORANGE_MONEY']);
    expect(v.parCategorie.map((c) => c.categorie)).toEqual(['CONSULTATION', 'EXAMEN']);
    expect(v.parCaissier).toEqual([
      { caissier: 'Fanta Camara', montantGnf: 200000, nombre: 2 },
      { caissier: null, montantGnf: 50000, nombre: 1 },
    ]);
    expect(v.facturation).toEqual({ nombreFactures: 4, factureGnf: 400000, remisesGnf: 20000, resteGnf: 130000 });
    expect(v.impayes).toEqual({ nombreFactures: 2, montantGnf: 130000 });
    expect(v.pas).toBe('JOUR');
    expect(v.serie).toHaveLength(31);
    expect(v.serie[2]).toEqual({ debut: '2026-12-03T00:00:00.000Z', encaisseGnf: 250000 });
    expect(v.serie[0]!.encaisseGnf).toBe(0);
    expect(v.caisses).toEqual([expect.objectContaining({ id: 'sc-1', caissier: 'Fanta Camara', encaisseGnf: 200000, ecartGnf: -5000 })]);
  });

  it('ne compte que le confirme et non annule, dans son etablissement', async () => {
    await financesEtablissement('u-adm', 'MOIS', '2026-12-03');
    const where = prisma.encaissementVisite.aggregate.mock.calls[0][0].where;
    expect(where).toEqual({
      idStructure: 'cl-1', creeLe: { gte: new Date('2026-12-01T00:00:00Z'), lt: new Date('2027-01-01T00:00:00Z') },
      statut: 'CONFIRME', annuleLe: null,
    });
    expect(prisma.sessionCaisse.findMany.mock.calls[0][0].where.idStructure).toBe('cl-1');
  });

  it('reserve a l administrateur de l etablissement', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'MEDECIN', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    await expect(financesEtablissement('u-med', 'JOUR')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.encaissementVisite.aggregate).not.toHaveBeenCalled();
  });
});
