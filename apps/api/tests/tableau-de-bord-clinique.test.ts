// Le tableau de bord du directeur, lot 1 (2026-12-14).
//
// Ce que ce fichier tient :
//   - les tranches d'age et la lecture du sexe ;
//   - une identite a completer (date et sexe inventes) n'entre pas dans la
//     pyramide des ages ;
//   - le graphique a toutes ses tranches, meme a zero ;
//   - un etablissement sans lits n'a pas de case « lits » ;
//   - seul un etablissement de soins a un tableau de bord.
import { ForbiddenError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn() },
    consultation: { count: jest.fn() },
    encaissementVisite: { aggregate: jest.fn() },
    demandeRendezVous: { count: jest.fn() },
    ligneFactureVisite: { groupBy: jest.fn() },
    lit: { count: jest.fn() },
    sejour: { count: jest.fn() },
    $queryRaw: jest.fn(),
  };
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $queryRaw: M } };

import { sexeLu, tableauDeBord, trancheAge } from '../src/services/tableau-de-bord-clinique.service';

/** Le texte SQL d'un appel a $queryRaw (gabarit balise). */
const sqlDe = (appel: unknown[]) => (appel[0] as string[]).join('?');

describe('les tranches d age et le sexe', () => {
  it('coupe aux bornes', () => {
    expect([0, 4, 5, 14, 15, 24, 25, 49, 50, 64, 65, 99].map(trancheAge)).toEqual([
      '0-4', '0-4', '5-14', '5-14', '15-24', '15-24', '25-49', '25-49', '50-64', '50-64', '65+', '65+',
    ]);
  });

  it('lit F, M, H et les mots entiers ; le reste est non renseigne', () => {
    expect(['F', 'f', 'Feminin', 'M', 'H', 'Masculin', 'homme', '', null, 'X'].map(sexeLu)).toEqual([
      'F', 'F', 'F', 'H', 'H', 'H', 'H', null, null, null,
    ]);
  });
});

describe('le tableau de bord', () => {
  let litsTotal = 0;

  beforeEach(() => {
    jest.clearAllMocks();
    litsTotal = 0;
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    prisma.$queryRaw.mockImplementation(async (...appel: unknown[]) => {
      const sql = sqlDe(appel);
      if (sql.includes('"recusAvant"')) {
        return [{ recus: 3n, visites: 4n, nouveaux: 2n, recusAvant: 2n, visitesAvant: 2n, nouveauxAvant: 2n }];
      }
      if (sql.includes('date_trunc')) {
        return [{ tranche: new Date('2026-12-05T00:00:00Z'), nouveaux: 1n, revenus: 1n }];
      }
      return [
        { age: 36, sexe: 'F', aCompleter: false, nombre: 2n },
        { age: 3, sexe: 'M', aCompleter: false, nombre: 1n },
        { age: 26, sexe: 'M', aCompleter: true, nombre: 4n },
        { age: 70, sexe: '', aCompleter: false, nombre: 1n },
      ];
    });
    prisma.consultation.count.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
      if (where['enLigne'] === true) return 2;
      if (where['enLigne'] === false) return 5;
      return 6;
    });
    prisma.encaissementVisite.aggregate.mockImplementation(async ({ where }: { where: { creeLe: { gte: Date } } }) => ({
      _sum: { montantGnf: where.creeLe.gte.getUTCMonth() === 11 ? 900000 : 600000 },
    }));
    prisma.demandeRendezVous.count.mockResolvedValue(3);
    prisma.ligneFactureVisite.groupBy.mockResolvedValue([
      { categorie: 'SOIN', _count: { _all: 2 } },
      { categorie: 'CONSULTATION', _count: { _all: 7 } },
      { categorie: 'EXAMEN', _count: { _all: 2 } },
    ]);
    prisma.lit.count.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
      if (litsTotal === 0) return 0;
      if (where['etat'] === 'HORS_SERVICE') return 1;
      if (where['mouvements']) return 6;
      return litsTotal;
    });
    prisma.sejour.count.mockResolvedValue(7);
  });

  it('rassemble les chiffres du mois et ceux du mois d avant', async () => {
    const v = await tableauDeBord('adm', 'MOIS', '2026-12-10');

    expect(v.dateDebut).toBe('2026-12-01T00:00:00.000Z');
    expect(v.pas).toBe('JOUR');
    expect(v.patients).toEqual({ recus: 3, visites: 4, nouveaux: 2, recusAvant: 2, visitesAvant: 2, nouveauxAvant: 2 });
    expect(v.consultations).toEqual({ cabinet: 5, enLigne: 2, totalAvant: 6 });
    expect(v.recettes).toEqual({ encaisseGnf: 900000, encaisseAvantGnf: 600000 });
    expect(v.demandesEnAttente).toBe(3);
    // Le plus frequent en tete ; a egalite, l'ordre alphabetique.
    expect(v.activite).toEqual([
      { categorie: 'CONSULTATION', nombre: 7 }, { categorie: 'EXAMEN', nombre: 2 }, { categorie: 'SOIN', nombre: 2 },
    ]);
  });

  it('le graphique a tous les jours du mois, meme a zero', async () => {
    const v = await tableauDeBord('adm', 'MOIS', '2026-12-10');
    expect(v.serie).toHaveLength(31);
    expect(v.serie[4]).toEqual({ debut: '2026-12-05T00:00:00.000Z', nouveaux: 1, revenus: 1 });
    expect(v.serie[0]).toEqual({ debut: '2026-12-01T00:00:00.000Z', nouveaux: 0, revenus: 0 });
  });

  it('une identite a completer ou un sexe illisible reste hors de la pyramide', async () => {
    const v = await tableauDeBord('adm', 'MOIS', '2026-12-10');
    expect(v.ages.find((a) => a.tranche === '25-49')).toEqual({ tranche: '25-49', femmes: 2, hommes: 0 });
    expect(v.ages.find((a) => a.tranche === '0-4')).toEqual({ tranche: '0-4', femmes: 0, hommes: 1 });
    expect(v.ages.map((a) => a.tranche)).toEqual(['0-4', '5-14', '15-24', '25-49', '50-64', '65+']);
    expect(v.nonRenseignes).toBe(5);
  });

  it('pas de lits : pas de case lits ; avec des lits : l etat du jour', async () => {
    expect((await tableauDeBord('adm', 'MOIS')).lits).toBeNull();
    litsTotal = 12;
    expect((await tableauDeBord('adm', 'MOIS')).lits).toEqual({ total: 12, horsService: 1, occupes: 6, sejoursEnCours: 7 });
  });

  it('ne lit que l etablissement du directeur, sans aucun texte des dossiers', async () => {
    await tableauDeBord('adm', 'JOUR', '2026-12-05');
    for (const appel of prisma.$queryRaw.mock.calls) {
      expect(appel).toContain('cl-1');
      expect(sqlDe(appel)).not.toMatch(/"motif"|"notes"|"nom"|"prenom"/);
    }
    const ou = prisma.consultation.count.mock.calls[0][0].where;
    expect(ou.OR).toEqual([{ episode: { idStructure: 'cl-1' } }, { asc: { idStructure: 'cl-1' } }]);
  });

  it('une pharmacie n a pas de tableau de soins', async () => {
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'ph-1', structure: { type: 'PHARMACIE' } });
    await expect(tableauDeBord('adm', 'MOIS')).rejects.toBeInstanceOf(ForbiddenError);
  });
});
