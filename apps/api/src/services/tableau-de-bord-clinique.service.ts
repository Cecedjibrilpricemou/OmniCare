// Le tableau de bord du directeur, lot 1 (2026-12-14).
//
// **Des nombres, jamais un dossier.** Le directeur pilote son etablissement :
// combien de patients, de visites, de consultations, de lits occupes. Aucun
// nom, aucun motif, aucun diagnostic ne sort d'ici.
//
// **Les periodes** sont celles de la page Finances (jour, semaine, mois,
// semestre, annee), coupees en UTC : la Guinee vit a l'heure UTC. Chaque
// chiffre se compare a la periode d'avant, de meme nature.
//
// **Ce qui compte** :
//   - une visite : un episode de soins ouvert dans la periode, pas annule ;
//   - un patient recu : une personne qui a eu au moins une visite (elle compte
//     une fois, meme venue trois fois) ;
//   - un nouveau patient : sa premiere visite dans l'etablissement tombe dans
//     la periode ;
//   - les lits et les demandes de rendez-vous : l'etat d'aujourd'hui.
import type { PeriodeFinances, TableauDeBordCliniqueView, TrancheAge } from '@baobaoheath/shared-types';
import { TRANCHES_AGE } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { bornesPeriode, periodePrecedente, tranches } from './finances-clinique.service';
import { etablissementDe } from './tarifs-clinique.service';

const PAS: Record<PeriodeFinances, TableauDeBordCliniqueView['pas']> = {
  JOUR: 'HEURE', SEMAINE: 'JOUR', MOIS: 'JOUR', SEMESTRE: 'MOIS', ANNEE: 'MOIS',
};

/** La tranche d'age d'un age en annees revolues. */
export function trancheAge(age: number): TrancheAge {
  if (age < 5) return '0-4';
  if (age < 15) return '5-14';
  if (age < 25) return '15-24';
  if (age < 50) return '25-49';
  if (age < 65) return '50-64';
  return '65+';
}

/** F, H, ou null quand le sexe n'est pas renseigne de facon lisible. */
export function sexeLu(brut: string | null): 'F' | 'H' | null {
  const s = (brut ?? '').trim().toUpperCase();
  if (s === 'F' || s.startsWith('FEM')) return 'F';
  if (s === 'M' || s === 'H' || s.startsWith('MASC') || s.startsWith('HOM')) return 'H';
  return null;
}

type Ligne = Record<string, bigint | number | null>;
const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

export async function tableauDeBord(idUtilisateur: string, periode: PeriodeFinances, date?: string): Promise<TableauDeBordCliniqueView> {
  const idStructure = await etablissementDe(idUtilisateur, 'GESTION_FINANCES');
  const { debut, fin } = bornesPeriode(periode, date);
  const avant = periodePrecedente(periode, debut);
  const pas = PAS[periode];
  const tronque = pas === 'HEURE' ? 'hour' : pas === 'JOUR' ? 'day' : 'month';
  // L'age se compte a la fin de la periode, ou aujourd'hui si elle court encore.
  const repereAge = new Date(Math.min(fin.getTime(), Date.now()));

  const consultations = { OR: [{ episode: { idStructure } }, { asc: { idStructure } }], statut: { not: 'ANNULEE' as const } };
  const encaisse = { idStructure, statut: 'CONFIRME' as const, annuleLe: null };
  const litsDeLaStructure = { actif: true, chambre: { idStructure, actif: true } };

  const [
    totaux, serieBrute, agesBruts, cabinet, enLigne, consultationsAvant,
    recettes, recettesAvant, demandesEnAttente, activite,
    litsTotal, litsHorsService, litsOccupes, sejoursEnCours,
  ] = await Promise.all([
    // La premiere visite de chaque patient dans l'etablissement fait de lui
    // un nouveau patient ; les deux periodes se lisent d'un seul passage.
    prisma.$queryRaw<Ligne[]>`
      WITH premieres AS (
        SELECT DISTINCT ON ("idPatient") "id" FROM "episodes_soins"
        WHERE "idStructure" = ${idStructure} AND "statut" <> 'ANNULE'
        ORDER BY "idPatient", "ouvertLe", "id"
      )
      SELECT
        COUNT(DISTINCT e."idPatient") FILTER (WHERE e."ouvertLe" >= ${debut}) AS "recus",
        COUNT(*) FILTER (WHERE e."ouvertLe" >= ${debut}) AS "visites",
        COUNT(p."id") FILTER (WHERE e."ouvertLe" >= ${debut}) AS "nouveaux",
        COUNT(DISTINCT e."idPatient") FILTER (WHERE e."ouvertLe" < ${debut}) AS "recusAvant",
        COUNT(*) FILTER (WHERE e."ouvertLe" < ${debut}) AS "visitesAvant",
        COUNT(p."id") FILTER (WHERE e."ouvertLe" < ${debut}) AS "nouveauxAvant"
      FROM "episodes_soins" e LEFT JOIN premieres p ON p."id" = e."id"
      WHERE e."idStructure" = ${idStructure} AND e."statut" <> 'ANNULE'
        AND e."ouvertLe" >= ${avant.debut} AND e."ouvertLe" < ${fin}`,
    prisma.$queryRaw<{ tranche: Date; nouveaux: bigint; revenus: bigint }[]>`
      WITH premieres AS (
        SELECT DISTINCT ON ("idPatient") "id" FROM "episodes_soins"
        WHERE "idStructure" = ${idStructure} AND "statut" <> 'ANNULE'
        ORDER BY "idPatient", "ouvertLe", "id"
      )
      SELECT date_trunc(${tronque}, e."ouvertLe") AS "tranche",
        COUNT(p."id") AS "nouveaux",
        COUNT(*) - COUNT(p."id") AS "revenus"
      FROM "episodes_soins" e LEFT JOIN premieres p ON p."id" = e."id"
      WHERE e."idStructure" = ${idStructure} AND e."statut" <> 'ANNULE'
        AND e."ouvertLe" >= ${debut} AND e."ouvertLe" < ${fin}
      GROUP BY 1`,
    // Les patients recus, une fois chacun : leur age et leur sexe, rien d'autre.
    prisma.$queryRaw<{ age: number | null; sexe: string | null; aCompleter: boolean; nombre: bigint }[]>`
      SELECT date_part('year', age(${repereAge}, pa."dateNaissance"))::int AS "age",
        pa."sexe" AS "sexe", pa."identiteACompleter" AS "aCompleter", COUNT(*) AS "nombre"
      FROM "patients" pa
      WHERE pa."id" IN (
        SELECT "idPatient" FROM "episodes_soins"
        WHERE "idStructure" = ${idStructure} AND "statut" <> 'ANNULE'
          AND "ouvertLe" >= ${debut} AND "ouvertLe" < ${fin}
      )
      GROUP BY 1, 2, 3`,
    prisma.consultation.count({ where: { ...consultations, enLigne: false, consulteeLE: { gte: debut, lt: fin } } }),
    prisma.consultation.count({ where: { ...consultations, enLigne: true, consulteeLE: { gte: debut, lt: fin } } }),
    prisma.consultation.count({ where: { ...consultations, consulteeLE: { gte: avant.debut, lt: avant.fin } } }),
    prisma.encaissementVisite.aggregate({ where: { ...encaisse, creeLe: { gte: debut, lt: fin } }, _sum: { montantGnf: true } }),
    prisma.encaissementVisite.aggregate({ where: { ...encaisse, creeLe: { gte: avant.debut, lt: avant.fin } }, _sum: { montantGnf: true } }),
    prisma.demandeRendezVous.count({ where: { idStructure, statut: 'EN_ATTENTE' } }),
    prisma.ligneFactureVisite.groupBy({
      by: ['categorie'],
      where: { ajouteeLe: { gte: debut, lt: fin }, annuleeLe: null, facture: { idStructure, statut: { not: 'ANNULEE' } } },
      _count: { _all: true },
    }),
    prisma.lit.count({ where: litsDeLaStructure }),
    prisma.lit.count({ where: { ...litsDeLaStructure, etat: 'HORS_SERVICE' } }),
    prisma.lit.count({ where: { ...litsDeLaStructure, mouvements: { some: { fin: null } } } }),
    prisma.sejour.count({ where: { idStructure, statut: { in: ['EN_COURS', 'SORTIE_DECIDEE'] } } }),
  ]);

  const t = totaux[0] ?? {};
  const parTranche = new Map(serieBrute.map((p) => [new Date(p.tranche).getTime(), p]));

  const ages = new Map<TrancheAge, { femmes: number; hommes: number }>(TRANCHES_AGE.map((a) => [a, { femmes: 0, hommes: 0 }]));
  let nonRenseignes = 0;
  for (const l of agesBruts) {
    const sexe = sexeLu(l.sexe);
    const nombre = n(l.nombre);
    // Une identite a completer porte une date et un sexe inventes : on ne les compte pas.
    if (l.aCompleter || sexe === null || l.age === null || l.age < 0) { nonRenseignes += nombre; continue; }
    const compte = ages.get(trancheAge(l.age))!;
    if (sexe === 'F') compte.femmes += nombre; else compte.hommes += nombre;
  }

  return {
    periode,
    dateDebut: debut.toISOString(),
    dateFin: fin.toISOString(),
    pas,
    patients: {
      recus: n(t['recus']), visites: n(t['visites']), nouveaux: n(t['nouveaux']),
      recusAvant: n(t['recusAvant']), visitesAvant: n(t['visitesAvant']), nouveauxAvant: n(t['nouveauxAvant']),
    },
    consultations: { cabinet, enLigne, totalAvant: consultationsAvant },
    lits: litsTotal > 0 ? { total: litsTotal, horsService: litsHorsService, occupes: litsOccupes, sejoursEnCours } : null,
    recettes: { encaisseGnf: recettes._sum.montantGnf ?? 0, encaisseAvantGnf: recettesAvant._sum.montantGnf ?? 0 },
    demandesEnAttente,
    serie: tranches(pas, debut, fin).map((d) => {
      const p = parTranche.get(d.getTime());
      return { debut: d.toISOString(), nouveaux: n(p?.nouveaux), revenus: n(p?.revenus) };
    }),
    activite: activite
      .map((a) => ({ categorie: a.categorie, nombre: a._count._all }))
      .sort((a, b) => b.nombre - a.nombre || a.categorie.localeCompare(b.categorie)),
    ages: TRANCHES_AGE.map((tranche) => ({ tranche, ...ages.get(tranche)! })),
    nonRenseignes,
  };
}
