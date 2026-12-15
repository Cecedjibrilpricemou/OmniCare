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
    factureVisite: { aggregate: jest.fn(), groupBy: jest.fn(), findMany: jest.fn() },
    reglementAssureur: { groupBy: jest.fn() },
    assureur: { findMany: jest.fn(), findUnique: jest.fn() },
    ligneFactureVisite: { groupBy: jest.fn() },
    sessionCaisse: { findMany: jest.fn() },
    renduVisite: { aggregate: jest.fn(async () => ({ _sum: { montantGnf: 0 }, _count: { _all: 0 } })) },
    // 2026-12-15 : les heures des equipes ; sans reglage, 7 h et 19 h.
    equipesSoins: { findUnique: jest.fn(async () => null) },
    $queryRaw: jest.fn(),
  };
  return { prisma };
});
jest.mock('../src/services/document-emetteur.service', () => ({
  identiteDocument: jest.fn(async () => ({ nom: 'Clinique <Ambroise>', telephone: '620000000', emailContact: '', copyright: '© Clinique' })),
}));

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $queryRaw: M } };

import { actesDuBordereau, bordereauAssureur, bornesPeriode, equipeDeLHeure, financesEtablissement, periodePrecedente, tranches } from '../src/services/finances-clinique.service';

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
    prisma.factureVisite.aggregate.mockResolvedValue({ _sum: { totalGnf: 400000, remiseGnf: 20000, payeGnf: 250000, partAssureurGnf: 0 }, _count: { _all: 4 } });
    prisma.factureVisite.groupBy.mockResolvedValue([]);
    prisma.reglementAssureur.groupBy.mockResolvedValue([]);
    prisma.assureur.findMany.mockResolvedValue([]);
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
    expect(v.facturation).toEqual({ nombreFactures: 4, factureGnf: 400000, remisesGnf: 20000, resteGnf: 130000, partAssureursGnf: 0 });
    expect(v.assureurs).toEqual([]);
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

describe('lot 5b : ce que doivent les assureurs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    prisma.utilisateur.findMany.mockResolvedValue([]);
    prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: 0 }, _count: { _all: 0 } });
    prisma.encaissementVisite.groupBy.mockResolvedValue([]);
    prisma.factureVisite.aggregate.mockResolvedValue({ _sum: { totalGnf: 300000, remiseGnf: 0, payeGnf: 20000, partAssureurGnf: 240000 }, _count: { _all: 3 } });
    prisma.ligneFactureVisite.groupBy.mockResolvedValue([]);
    prisma.sessionCaisse.findMany.mockResolvedValue([]);
    prisma.$queryRaw.mockResolvedValue([]);
    prisma.factureVisite.groupBy.mockResolvedValue([
      { idAssureur: 'as-1', _sum: { partAssureurGnf: 240000 }, _count: { _all: 3 } },
      { idAssureur: 'as-2', _sum: { partAssureurGnf: 50000 }, _count: { _all: 1 } },
    ]);
    prisma.reglementAssureur.groupBy.mockResolvedValue([
      { idAssureur: 'as-1', _sum: { montantGnf: 100000 }, _max: { creeLe: new Date('2026-12-01T10:00:00Z') } },
    ]);
    prisma.assureur.findMany.mockResolvedValue([{ id: 'as-1', nom: 'NSIA' }, { id: 'as-2', nom: 'SONAG' }]);
  });

  it('par assureur : facture, verse, reste du, le plus gros en tete', async () => {
    const v = await financesEtablissement('u-adm', 'MOIS', '2026-12-03');
    expect(v.facturation.partAssureursGnf).toBe(240000);
    // Le reste du par les patients ne compte pas la part des assureurs.
    expect(v.facturation.resteGnf).toBe(40000);
    expect(v.assureurs).toEqual([
      { idAssureur: 'as-1', assureur: 'NSIA', nombreFactures: 3, factureGnf: 240000, verseGnf: 100000, resteGnf: 140000, dernierVersementLe: '2026-12-01T10:00:00.000Z' },
      { idAssureur: 'as-2', assureur: 'SONAG', nombreFactures: 1, factureGnf: 50000, verseGnf: 0, resteGnf: 50000, dernierVersementLe: null },
    ]);
    expect(prisma.factureVisite.groupBy.mock.calls[0][0].where).toEqual({ idStructure: 'cl-1', statut: { not: 'ANNULEE' }, idAssureur: { not: null } });
    expect(prisma.reglementAssureur.groupBy.mock.calls[0][0].where).toEqual({ idStructure: 'cl-1' });
  });

  it('le bordereau ne nomme pas les examens : un nom d examen peut dire la maladie', () => {
    expect(actesDuBordereau([
      { libelle: 'Consultation', quantite: 1, source: 'ACTE' },
      { libelle: 'Serologie VIH', quantite: 1, source: 'EXAMEN' },
      { libelle: 'NFS', quantite: 1, source: 'EXAMEN' },
      { libelle: 'Injection', quantite: 2, source: 'ACTE' },
    ])).toBe('Consultation, Injection x2, Examens de laboratoire (2)');
  });

  it('le bordereau du mois : ses factures, ses totaux, rien d echappe', async () => {
    prisma.assureur.findUnique.mockResolvedValue({ nom: 'NSIA', code: 'NS' });
    prisma.factureVisite.findMany.mockResolvedValue([{
      numero: 'FV-2026-000001', creeLe: new Date('2026-12-02T09:00:00Z'), totalGnf: 100000, remiseGnf: 0, partAssureurGnf: 80000,
      numeroAssure: 'NSIA-001', tauxAssurancePourcent: 80,
      patient: { utilisateur: { prenom: 'Awa', nom: '<Diallo>' } },
      lignes: [{ libelle: 'Consultation', quantite: 1, source: 'ACTE' }, { libelle: 'Serologie VIH', quantite: 1, source: 'EXAMEN' }],
    }]);
    const html = await bordereauAssureur('u-adm', 'as-1', '2026-12');
    expect(prisma.factureVisite.findMany.mock.calls[0][0].where).toEqual({
      idStructure: 'cl-1', idAssureur: 'as-1', statut: { not: 'ANNULEE' },
      creeLe: { gte: new Date('2026-12-01T00:00:00Z'), lt: new Date('2027-01-01T00:00:00Z') },
    });
    expect(html).toContain('NSIA (NS)');
    expect(html).toContain('&lt;Diallo&gt;');
    expect(html).toContain('Clinique &lt;Ambroise&gt;');
    expect(html).not.toContain('VIH');
    expect(html).toContain('Montant a regler par NSIA : 80 000 GNF');
  });

  it('un mois mal ecrit est refuse ; un autre etablissement ne lit rien', async () => {
    await expect(bordereauAssureur('u-adm', 'as-1', '2026-13')).rejects.toThrow(/AAAA-MM/);
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'MEDECIN', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    await expect(bordereauAssureur('u-med', 'as-1', '2026-12')).rejects.toBeInstanceOf(ForbiddenError);
    expect(prisma.factureVisite.findMany).not.toHaveBeenCalled();
  });
});

// 2026-12-15 : l'argent de l'equipe de jour et de celle de nuit, a l'heure du paiement.
describe('l argent des equipes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    prisma.utilisateur.findMany.mockResolvedValue([]);
    prisma.encaissementVisite.aggregate.mockResolvedValue({ _sum: { montantGnf: 0 }, _count: { _all: 0 } });
    prisma.encaissementVisite.groupBy.mockResolvedValue([]);
    prisma.factureVisite.aggregate.mockResolvedValue({ _sum: {}, _count: { _all: 0 } });
    prisma.factureVisite.groupBy.mockResolvedValue([]);
    prisma.reglementAssureur.groupBy.mockResolvedValue([]);
    prisma.assureur.findMany.mockResolvedValue([]);
    prisma.ligneFactureVisite.groupBy.mockResolvedValue([]);
    prisma.sessionCaisse.findMany.mockResolvedValue([]);
    prisma.equipesSoins.findUnique.mockResolvedValue(null);
  });

  /** Les deux requetes du tableau general, puis celles des equipes : la periode, puis la precedente. */
  function requetes(periode: unknown[], precedente: unknown[]) {
    prisma.$queryRaw
      .mockResolvedValueOnce([]).mockResolvedValueOnce([])
      .mockResolvedValueOnce(periode).mockResolvedValueOnce(precedente);
  }

  it('une heure est du jour de 7 h a 19 h, de la nuit sinon ; les heures se reglent', () => {
    const h = { debutJour: 7, debutNuit: 19 };
    expect([6, 7, 12, 18, 19, 23, 0].map((x) => equipeDeLHeure(x, h))).toEqual(['NUIT', 'JOUR', 'JOUR', 'JOUR', 'NUIT', 'NUIT', 'NUIT']);
    expect(equipeDeLHeure(7, { debutJour: 8, debutNuit: 20 })).toBe('NUIT');
    expect(equipeDeLHeure(19, { debutJour: 8, debutNuit: 20 })).toBe('JOUR');
  });

  it('range chaque paiement par l heure ou il est encaisse, sur la periode et la precedente', async () => {
    requetes([
      { tranche: new Date('2026-12-03T00:00:00Z'), heure: 9, nombre: 2n, montant: 100000n },
      { tranche: new Date('2026-12-03T00:00:00Z'), heure: 21, nombre: 1n, montant: 40000n },
      { tranche: new Date('2026-12-04T00:00:00Z'), heure: 2, nombre: 1n, montant: 15000n },
      { tranche: new Date('2026-12-04T00:00:00Z'), heure: 18, nombre: 3n, montant: 60000n },
    ], [{ heure: 10, nombre: 1n, montant: 80000n }, { heure: 23, nombre: 1n, montant: 20000n }]);
    const v = await financesEtablissement('u-adm', 'MOIS', '2026-12-03');
    expect(v.equipes.debutJour).toBe(7);
    expect(v.equipes.debutNuit).toBe(19);
    expect(v.equipes.parEquipe).toEqual([
      { equipe: 'JOUR', encaisseGnf: 160000, nombre: 5, encaissePrecedentGnf: 80000 },
      { equipe: 'NUIT', encaisseGnf: 55000, nombre: 2, encaissePrecedentGnf: 20000 },
    ]);
    expect(v.equipes.serie).toHaveLength(31);
    expect(v.equipes.serie[2]).toEqual({ debut: '2026-12-03T00:00:00.000Z', jourGnf: 100000, nuitGnf: 40000 });
    expect(v.equipes.serie[3]).toEqual({ debut: '2026-12-04T00:00:00.000Z', jourGnf: 60000, nuitGnf: 15000 });
    expect(v.equipes.serie[0]).toEqual({ debut: '2026-12-01T00:00:00.000Z', jourGnf: 0, nuitGnf: 0 });
  });

  it('suit les heures reglees par l etablissement', async () => {
    prisma.equipesSoins.findUnique.mockResolvedValue({ debutJour: 8, debutNuit: 20 });
    requetes([{ tranche: new Date('2026-12-03T07:00:00Z'), heure: 7, nombre: 1n, montant: 5000n }], []);
    const v = await financesEtablissement('u-adm', 'JOUR', '2026-12-03');
    expect(v.equipes.parEquipe.map((e) => e.encaisseGnf)).toEqual([0, 5000]);
    expect(v.equipes.serie).toHaveLength(24);
    expect(v.equipes.serie[7]).toEqual({ debut: '2026-12-03T07:00:00.000Z', jourGnf: 0, nuitGnf: 5000 });
  });

  it('ne compte que le confirme et non annule, dans son etablissement et sa periode', async () => {
    requetes([], []);
    await financesEtablissement('u-adm', 'SEMAINE', '2026-12-03');
    const [sqlPeriode, sqlPrecedente] = prisma.$queryRaw.mock.calls.slice(2) as [[TemplateStringsArray, ...unknown[]], [TemplateStringsArray, ...unknown[]]];
    expect(sqlPeriode[0].join('?')).toContain(`"statut" = 'CONFIRME' AND "annuleLe" IS NULL`);
    expect(sqlPeriode.slice(1)).toEqual(['day', 'cl-1', new Date('2026-11-30T00:00:00Z'), new Date('2026-12-07T00:00:00Z')]);
    expect(sqlPrecedente.slice(1)).toEqual(['cl-1', new Date('2026-11-23T00:00:00Z'), new Date('2026-11-30T00:00:00Z')]);
    expect(prisma.equipesSoins.findUnique).toHaveBeenCalledWith({ where: { idStructure: 'cl-1' }, select: { debutJour: true, debutNuit: true } });
  });
});
