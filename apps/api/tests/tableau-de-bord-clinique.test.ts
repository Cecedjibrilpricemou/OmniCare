// Le tableau de bord du directeur, lot 1 (2026-12-14).
//
// Ce que ce fichier tient :
//   - les tranches d'age et la lecture du sexe ;
//   - une identite a completer (date et sexe inventes) n'entre pas dans la
//     pyramide des ages ;
//   - le graphique a toutes ses tranches, meme a zero ;
//   - un etablissement sans lits n'a pas de case « lits » ;
//   - seul un etablissement de soins a un tableau de bord ;
//   - lot 2 : le taux d'occupation des lits (le temps passe dans les lits
//     rapporte au temps des lits en service), l'alerte « presque plein », le
//     stock du jour, les rendez-vous et la consultation en ligne, les alertes
//     dans l'ordre de gravite ;
//   - lot 3 : l'affluence par jour (lundi d'abord) et par heure, les dix
//     communes en tete, les consultations de chaque medecin, le temps de
//     reponse de l'accueil, qui paie quoi.
import { ForbiddenError } from '../src/utils/app-error';

jest.mock('../src/config/prisma', () => {
  const prisma = {
    utilisateur: { findUnique: jest.fn(), findMany: jest.fn() },
    factureVisite: { aggregate: jest.fn() },
    consultation: { count: jest.fn() },
    encaissementVisite: { aggregate: jest.fn() },
    demandeRendezVous: { count: jest.fn(), groupBy: jest.fn() },
    ligneFactureVisite: { groupBy: jest.fn() },
    lit: { count: jest.fn() },
    sejour: { count: jest.fn() },
    mouvementLit: { findMany: jest.fn() },
    demandeAnalyse: { count: jest.fn() },
    stock: { findMany: jest.fn() },
    rendezVous: { groupBy: jest.fn() },
    remboursementSeance: { aggregate: jest.fn(), count: jest.fn() },
    sessionCaisse: { count: jest.fn() },
    $queryRaw: jest.fn(),
  };
  return { prisma };
});

type M = jest.Mock;
const { prisma } = jest.requireMock('../src/config/prisma') as { prisma: Record<string, Record<string, M>> & { $queryRaw: M } };

import {
  detailsClinique, litsPresquePleins, regrouperCommunes, servicesClinique, sexeLu, tableauDeBord, tauxOccupation, trancheAge,
} from '../src/services/tableau-de-bord-clinique.service';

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

const H = (j: number, h: number) => new Date(Date.UTC(2026, 11, j, h));

describe('le taux d occupation des lits', () => {
  const jours = [H(3, 0), H(4, 0), H(5, 0), H(8, 0)];

  it('le temps passe dans les lits, rapporte au temps des lits en service', () => {
    const mouvements = [
      { debut: H(3, 10), fin: H(5, 10) },
      { debut: H(5, 8), fin: null },
    ];
    // Le 3 : 14 h sur 48 ; le 4 : 24 sur 48 ; le 5 : 10 + 16 sur 48 ; le 8 est a venir.
    expect(tauxOccupation(mouvements, jours, 'JOUR', 2, H(7, 8))).toEqual([29, 50, 54, 0]);
  });

  it('sans lit en service, zero ; jamais plus de 100 %', () => {
    expect(tauxOccupation([{ debut: H(1, 0), fin: null }], jours, 'JOUR', 0, H(7, 8))).toEqual([0, 0, 0, 0]);
    expect(tauxOccupation([{ debut: H(1, 0), fin: null }, { debut: H(1, 0), fin: null }], [H(3, 0)], 'JOUR', 1, H(7, 8))).toEqual([100]);
  });

  it('presque plein : un lit libre sur dix au plus, et au moins un', () => {
    expect(litsPresquePleins(20, 18)).toBe(2);
    expect(litsPresquePleins(20, 17)).toBeNull();
    expect(litsPresquePleins(5, 4)).toBe(1);
    expect(litsPresquePleins(5, 3)).toBeNull();
    expect(litsPresquePleins(0, 0)).toBeNull();
  });
});

describe('les services', () => {
  const MAINTENANT = H(14, 9);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    prisma.mouvementLit.findMany.mockResolvedValue([]);
    prisma.lit.count.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => (where['mouvements'] ? 10 : 10));
    prisma.sejour.count.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => (where['entreeLe'] ? 4 : 3));
    prisma.$queryRaw.mockImplementation(async (...appel: unknown[]) => {
      const sql = sqlDe(appel);
      if (sql.includes('"jours"')) return [{ jours: 2.46 }];
      if (sql.includes('"heures"')) return [{ heures: 5.04 }];
      if (sql.includes('date_trunc')) return [{ tranche: H(5, 0), nombre: 2n }];
      return [{ libelle: 'NFS', nombre: 3n }];
    });
    prisma.demandeAnalyse.count.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => (where['creeLe'] ? 5 : 3));
    prisma.stock.findMany.mockResolvedValue([
      { quantite: 0, seuilAlerte: 5, lots: [] },
      { quantite: 3, seuilAlerte: 5, lots: [{ quantite: 3, datePeremption: H(20, 0), prixAchatGnf: 1000 }] },
      { quantite: 50, seuilAlerte: 5, lots: [{ quantite: 10, datePeremption: H(1, 0), prixAchatGnf: 500 }, { quantite: 40, datePeremption: null, prixAchatGnf: 200 }] },
    ]);
    prisma.demandeRendezVous.groupBy.mockResolvedValue([
      { statut: 'ACCEPTEE', _count: { _all: 6 } }, { statut: 'REFUSEE', _count: { _all: 1 } }, { statut: 'EN_ATTENTE', _count: { _all: 2 } },
    ]);
    prisma.rendezVous.groupBy.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => (where['mode'] === 'EN_LIGNE'
      ? [{ statut: 'TERMINE', _count: { _all: 4 } }, { statut: 'INTERROMPU', _count: { _all: 1 } }, { statut: 'ANNULE', _count: { _all: 1 } }]
      : [{ statut: 'TERMINE', _count: { _all: 20 } }, { statut: 'PRESENT', _count: { _all: 1 } }, { statut: 'ABSENT', _count: { _all: 3 } },
        { statut: 'ANNULE', _count: { _all: 2 } }, { statut: 'PLANIFIE', _count: { _all: 7 } }]));
    prisma.remboursementSeance.aggregate.mockResolvedValue({ _sum: { montantGnf: 150000 }, _count: { _all: 2 } });
    prisma.remboursementSeance.count.mockResolvedValue(1);
    prisma.demandeRendezVous.count.mockResolvedValue(2);
    prisma.sessionCaisse.count.mockResolvedValue(0);
  });

  it('les lits, le laboratoire, les rendez-vous et la consultation en ligne', async () => {
    const v = await servicesClinique('adm', 'MOIS', '2026-12-10', MAINTENANT);
    expect(v.hospitalisation).toMatchObject({ entrees: 4, sorties: 3, dureeMoyenneJours: 2.5 });
    expect(v.hospitalisation!.serie).toHaveLength(31);
    expect(v.laboratoire).toMatchObject({ demandes: 5, validees: 3, delaiMoyenHeures: 5, examens: [{ libelle: 'NFS', nombre: 3 }] });
    expect(v.laboratoire.serie[4]).toEqual({ debut: '2026-12-05T00:00:00.000Z', nombre: 2 });
    expect(v.rendezVous).toEqual({
      demandes: { recues: 9, acceptees: 6, refusees: 1, enAttente: 2, annulees: 0 },
      venus: 21, absents: 3, annules: 2, aVenir: 7,
    });
    expect(v.teleconsultation).toEqual({ faites: 4, interrompues: 1, annulees: 1, remboursements: { nombre: 2, montantGnf: 150000 } });
  });

  it('le stock du jour : ruptures, sous le seuil, perimes, bientot perimes, valeur au prix d achat', async () => {
    const v = await servicesClinique('adm', 'MOIS', '2026-12-10', MAINTENANT);
    expect(v.stock).toEqual({ produits: 3, ruptures: 1, sousSeuil: 1, perimes: 1, bientotPerimes: 1, valeurGnf: 3000 + 5000 + 8000 });
  });

  it('les alertes du jour, les plus graves d abord ; rien a signaler, rien d affiche', async () => {
    const v = await servicesClinique('adm', 'MOIS', '2026-12-10', MAINTENANT);
    // 10 lits en service, 10 occupes : presque plein, zero lit libre.
    expect(v.alertes).toEqual([
      { code: 'LITS_PRESQUE_PLEINS', nombre: 0 },
      { code: 'RUPTURES', nombre: 1 },
      { code: 'PERIMES', nombre: 1 },
      { code: 'DEMANDES_ANCIENNES', nombre: 2 },
      { code: 'REMBOURSEMENTS_A_FAIRE', nombre: 1 },
    ]);
    // Les demandes anciennes : en attente depuis plus de 24 h.
    const anciennes = prisma.demandeRendezVous.count.mock.calls[0][0].where;
    expect(anciennes.creeLe.lt).toEqual(H(13, 9));
    // L'ecart de caisse regarde la veille.
    const caisse = prisma.sessionCaisse.count.mock.calls[0][0].where;
    expect(caisse.clotureeLe).toEqual({ gte: H(13, 0), lt: H(14, 0) });

    prisma.lit.count.mockResolvedValue(0);
    prisma.stock.findMany.mockResolvedValue([]);
    prisma.demandeRendezVous.count.mockResolvedValue(0);
    prisma.remboursementSeance.count.mockResolvedValue(0);
    const calme = await servicesClinique('adm', 'MOIS', '2026-12-10', MAINTENANT);
    expect(calme.alertes).toEqual([]);
    expect(calme.hospitalisation).toBeNull();
    expect(calme.stock).toBeNull();
  });
});

describe('les communes', () => {
  it('les dix premieres, le reste regroupe, les inconnues a part', () => {
    const lignes = [
      ...Array.from({ length: 12 }, (_, i) => ({ commune: `Commune ${String(i).padStart(2, '0')}`, nombre: 20 - i })),
      { commune: null, nombre: 4 }, { commune: '  ', nombre: 1 },
    ];
    const r = regrouperCommunes(lignes);
    expect(r.communes).toHaveLength(10);
    expect(r.communes[0]).toEqual({ commune: 'Commune 00', nombre: 20 });
    expect(r.autresCommunes).toBe(10 + 9);
    expect(r.communeInconnue).toBe(5);
  });
});

describe('l equipe et l argent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.utilisateur.findUnique.mockResolvedValue({ role: 'ADMIN_STRUCTURE', idStructure: 'cl-1', structure: { type: 'CLINIQUE' } });
    prisma.utilisateur.findMany.mockResolvedValue([
      { id: 'm1', prenom: 'Aissatou', nom: 'Bah' }, { id: 'm2', prenom: 'Mamadou', nom: 'Diallo' },
    ]);
    prisma.$queryRaw.mockImplementation(async (...appel: unknown[]) => {
      const sql = sqlDe(appel);
      if (sql.includes('ISODOW')) return [{ jour: 1, heure: 9, nombre: 5n }, { jour: 7, heure: 23, nombre: 1n }];
      if (sql.includes('"commune"')) return [{ commune: 'Ratoma', nombre: 3n }, { commune: null, nombre: 1n }];
      if (sql.includes('"idMedecin"')) {
        return [
          { idMedecin: 'm1', total: 4n, enLigne: 1n }, { idMedecin: 'm2', total: 9n, enLigne: 0n },
          { idMedecin: null, total: 2n, enLigne: 0n }, { idMedecin: 'parti', total: 1n, enLigne: 0n },
        ];
      }
      if (sql.includes('"traitees"')) return [{ traitees: 6n, heures: 13.26, dans24: 5n }];
      if (sql.includes('date_trunc')) return [{ tranche: new Date('2026-12-05T00:00:00Z'), montant: 300000n }];
      return [{ nombre: 2n, montant: 80000n }];
    });
    prisma.factureVisite.aggregate.mockResolvedValue({ _sum: { totalGnf: 1000000, remiseGnf: 50000, payeGnf: 600000, partAssureurGnf: 200000 } });
  });

  it('l affluence, lundi d abord ; les communes ; le temps de reponse de l accueil', async () => {
    const v = await detailsClinique('adm', 'MOIS', '2026-12-10');
    expect(v.affluence).toHaveLength(7);
    expect(v.affluence[0]![9]).toBe(5);
    expect(v.affluence[6]![23]).toBe(1);
    expect(v.communes).toEqual([{ commune: 'Ratoma', nombre: 3 }]);
    expect(v.communeInconnue).toBe(1);
    expect(v.accueil).toEqual({ traitees: 6, delaiMoyenHeures: 13.3, dansLes24h: 5 });
  });

  it('les medecins nommes, le plus actif d abord ; les consultations sans medecin connu a part', async () => {
    const v = await detailsClinique('adm', 'MOIS', '2026-12-10');
    expect(v.medecins).toEqual([
      { nom: 'Mamadou Diallo', consultations: 9, enLigne: 0 },
      { nom: 'Aissatou Bah', consultations: 4, enLigne: 1 },
    ]);
    expect(v.sansMedecin).toBe(3);
    // On ne demande que les comptes des medecins, et seulement leur nom.
    expect(prisma.utilisateur.findMany.mock.calls[0][0]).toEqual({
      where: { id: { in: ['m1', 'm2', 'parti'] } }, select: { id: true, prenom: true, nom: true },
    });
  });

  it('l argent : ce qui est entre, qui paie quoi, ce qui reste du', async () => {
    const v = await detailsClinique('adm', 'MOIS', '2026-12-10');
    expect(v.argent.serie).toHaveLength(31);
    expect(v.argent.serie[4]).toEqual({ debut: '2026-12-05T00:00:00.000Z', encaisseGnf: 300000 });
    expect(v.argent).toMatchObject({
      factureGnf: 1000000, remisesGnf: 50000, payePatientsGnf: 600000, partAssureursGnf: 200000, resteGnf: 150000,
      impayes: { nombreFactures: 2, montantGnf: 80000 },
    });
  });
});
