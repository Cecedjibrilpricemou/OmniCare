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
import type { AlerteTableauDeBord, DetailsCliniqueView, PeriodeFinances, ServicesCliniqueView, TableauDeBordCliniqueView, TrancheAge } from '@baobaoheath/shared-types';
import { ALERTES_TABLEAU_DE_BORD, TRANCHES_AGE } from '@baobaoheath/shared-types';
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

// ── Lot 2 : les services (2026-12-14) ──────────────────────────────────────
//
// Les lits, le laboratoire, le stock, les rendez-vous, la consultation en
// ligne ; et ce qui demande l'attention du directeur aujourd'hui.

const HEURE_MS = 3_600_000;
const JOUR_MS = 86_400_000;
/** Un lit libre sur dix au plus (et au moins un) : l'etablissement est presque plein. */
const PART_LITS_LIBRES = 0.1;

/** La fin d'une tranche qui commence a `t`. */
function finTranche(pas: TableauDeBordCliniqueView['pas'], t: Date): Date {
  if (pas === 'HEURE') return new Date(t.getTime() + HEURE_MS);
  if (pas === 'JOUR') return new Date(t.getTime() + JOUR_MS);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1));
}

/**
 * Le taux d'occupation de chaque tranche, en % : le temps passe par les
 * patients dans les lits, rapporte au temps des lits en service. Une tranche
 * a venir vaut 0 ; celle qui court s'arrete a maintenant. Le nombre de lits
 * est celui d'aujourd'hui : un lit ajoute en cours de mois compte pour tout
 * le mois.
 */
export function tauxOccupation(
  mouvements: readonly { debut: Date; fin: Date | null }[],
  debuts: readonly Date[],
  pas: TableauDeBordCliniqueView['pas'],
  litsEnService: number,
  maintenant: Date,
): number[] {
  return debuts.map((t) => {
    const a = t.getTime();
    const b = Math.min(finTranche(pas, t).getTime(), maintenant.getTime());
    if (b <= a || litsEnService <= 0) return 0;
    let occupe = 0;
    for (const m of mouvements) {
      const debut = Math.max(a, m.debut.getTime());
      const fin = Math.min(b, (m.fin ?? maintenant).getTime());
      if (fin > debut) occupe += fin - debut;
    }
    return Math.min(100, Math.round((occupe * 100) / (litsEnService * (b - a))));
  });
}

/** Presque plein : il reste un lit libre sur dix, ou moins (au moins un). */
export function litsPresquePleins(enService: number, occupes: number): number | null {
  if (enService <= 0) return null;
  const libres = Math.max(0, enService - occupes);
  return libres <= Math.max(1, Math.floor(enService * PART_LITS_LIBRES)) ? libres : null;
}

const arrondi1 = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 10) / 10);

export async function servicesClinique(idUtilisateur: string, periode: PeriodeFinances, date?: string, maintenant = new Date()): Promise<ServicesCliniqueView> {
  const idStructure = await etablissementDe(idUtilisateur, 'GESTION_FINANCES');
  const { debut, fin } = bornesPeriode(periode, date);
  const pas = PAS[periode];
  const tronque = pas === 'HEURE' ? 'hour' : pas === 'JOUR' ? 'day' : 'month';
  const aujourdhui = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate()));
  const hier = new Date(aujourdhui.getTime() - JOUR_MS);

  const dansLaPeriode = { gte: debut, lt: fin };
  const litsEnService = { actif: true, etat: { not: 'HORS_SERVICE' as const }, chambre: { idStructure, actif: true } };
  const rdvDeLaStructure = { OR: [{ episode: { idStructure } }, { medecin: { idStructure } }] };
  const demandesAnalyse = { episode: { idStructure }, statut: { not: 'ANNULEE' as const } };

  const [
    mouvements, enService, occupes, entrees, sorties, dureeBrute,
    demandesLabo, valideesLabo, delaiBrut, serieLabo, examens,
    stocks, demandesRdv, rdv, tele, remboursements,
    demandesAnciennes, ecarts, aRembourser,
  ] = await Promise.all([
    // Les passages dans les lits qui touchent la periode : des dates, rien d'autre.
    prisma.mouvementLit.findMany({
      where: { lit: { chambre: { idStructure } }, debut: { lt: fin }, OR: [{ fin: null }, { fin: { gt: debut } }] },
      select: { debut: true, fin: true },
      take: 50_000,
    }),
    prisma.lit.count({ where: litsEnService }),
    prisma.lit.count({ where: { ...litsEnService, mouvements: { some: { fin: null } } } }),
    prisma.sejour.count({ where: { idStructure, entreeLe: dansLaPeriode } }),
    prisma.sejour.count({ where: { idStructure, sortieLe: dansLaPeriode } }),
    prisma.$queryRaw<{ jours: number | null }[]>`
      SELECT AVG(EXTRACT(EPOCH FROM ("sortieLe" - "entreeLe"))) / 86400 AS "jours"
      FROM "sejours"
      WHERE "idStructure" = ${idStructure} AND "entreeLe" IS NOT NULL
        AND "sortieLe" >= ${debut} AND "sortieLe" < ${fin}`,
    prisma.demandeAnalyse.count({ where: { ...demandesAnalyse, creeLe: dansLaPeriode } }),
    prisma.demandeAnalyse.count({ where: { ...demandesAnalyse, valideeLe: dansLaPeriode } }),
    prisma.$queryRaw<{ heures: number | null }[]>`
      SELECT AVG(EXTRACT(EPOCH FROM (d."valideeLe" - d."creeLe"))) / 3600 AS "heures"
      FROM "demandes_analyse" d JOIN "episodes_soins" e ON e."id" = d."idEpisode"
      WHERE e."idStructure" = ${idStructure} AND d."statut" <> 'ANNULEE'
        AND d."valideeLe" >= ${debut} AND d."valideeLe" < ${fin}`,
    prisma.$queryRaw<{ tranche: Date; nombre: bigint }[]>`
      SELECT date_trunc(${tronque}, d."creeLe") AS "tranche", COUNT(*) AS "nombre"
      FROM "demandes_analyse" d JOIN "episodes_soins" e ON e."id" = d."idEpisode"
      WHERE e."idStructure" = ${idStructure} AND d."statut" <> 'ANNULEE'
        AND d."creeLe" >= ${debut} AND d."creeLe" < ${fin}
      GROUP BY 1`,
    // Le catalogue des examens, pas les resultats.
    prisma.$queryRaw<{ libelle: string; nombre: bigint }[]>`
      SELECT x."libelle" AS "libelle", COUNT(*) AS "nombre"
      FROM "lignes_demande_analyse" l
        JOIN "demandes_analyse" d ON d."id" = l."idDemande"
        JOIN "episodes_soins" e ON e."id" = d."idEpisode"
        JOIN "examens" x ON x."id" = l."idExamen"
      WHERE e."idStructure" = ${idStructure} AND d."statut" <> 'ANNULEE'
        AND d."creeLe" >= ${debut} AND d."creeLe" < ${fin}
      GROUP BY x."libelle"
      ORDER BY 2 DESC, 1
      LIMIT 10`,
    prisma.stock.findMany({
      where: { idStructure },
      select: { quantite: true, seuilAlerte: true, lots: { where: { quantite: { gt: 0 } }, select: { quantite: true, datePeremption: true, prixAchatGnf: true } } },
      take: 5000,
    }),
    prisma.demandeRendezVous.groupBy({ by: ['statut'], where: { idStructure, creeLe: dansLaPeriode }, _count: { _all: true } }),
    prisma.rendezVous.groupBy({ by: ['statut'], where: { ...rdvDeLaStructure, prevuLe: dansLaPeriode }, _count: { _all: true } }),
    prisma.rendezVous.groupBy({ by: ['statut'], where: { ...rdvDeLaStructure, mode: 'EN_LIGNE', prevuLe: dansLaPeriode }, _count: { _all: true } }),
    prisma.remboursementSeance.aggregate({ where: { idStructure, creeLe: dansLaPeriode }, _sum: { montantGnf: true }, _count: { _all: true } }),
    // Les alertes regardent aujourd'hui, quelle que soit la periode.
    prisma.demandeRendezVous.count({ where: { idStructure, statut: 'EN_ATTENTE', creeLe: { lt: new Date(maintenant.getTime() - JOUR_MS) } } }),
    prisma.sessionCaisse.count({ where: { idStructure, clotureeLe: { gte: hier, lt: aujourdhui }, ecartGnf: { not: 0 } } }),
    prisma.remboursementSeance.count({ where: { idStructure, statut: 'A_FAIRE' } }),
  ]);

  // ── Le stock, aujourd'hui ──
  const bientot = maintenant.getTime() + 30 * JOUR_MS;
  let stock: ServicesCliniqueView['stock'] = null;
  if (stocks.length > 0) {
    stock = { produits: stocks.length, ruptures: 0, sousSeuil: 0, perimes: 0, bientotPerimes: 0, valeurGnf: 0 };
    for (const s of stocks) {
      if (s.quantite <= 0) stock.ruptures++;
      else if (s.quantite <= s.seuilAlerte) stock.sousSeuil++;
      const dates = s.lots.map((l) => l.datePeremption?.getTime()).filter((t): t is number => t !== undefined);
      if (dates.some((t) => t <= maintenant.getTime())) stock.perimes++;
      else if (dates.some((t) => t <= bientot)) stock.bientotPerimes++;
      for (const l of s.lots) stock.valeurGnf += l.quantite * l.prixAchatGnf;
    }
  }

  const compte = <S extends string>(lignes: { statut: S; _count: { _all: number } }[], ...statuts: S[]) =>
    lignes.filter((l) => statuts.includes(l.statut)).reduce((a, l) => a + l._count._all, 0);

  // ── Les alertes, les plus graves d'abord ──
  const libres = litsPresquePleins(enService, occupes);
  const brutes: Record<AlerteTableauDeBord, number | null> = {
    LITS_PRESQUE_PLEINS: libres,
    RUPTURES: stock?.ruptures || null,
    PERIMES: stock?.perimes || null,
    DEMANDES_ANCIENNES: demandesAnciennes || null,
    ECART_CAISSE: ecarts || null,
    REMBOURSEMENTS_A_FAIRE: aRembourser || null,
  };
  const alertes = ALERTES_TABLEAU_DE_BORD.filter((c) => brutes[c] !== null).map((code) => ({ code, nombre: brutes[code]! }));

  const debuts = tranches(pas, debut, fin);
  const parTranche = new Map(serieLabo.map((p) => [new Date(p.tranche).getTime(), n(p.nombre)]));
  const aLits = enService > 0 || mouvements.length > 0;
  const taux = tauxOccupation(mouvements, debuts, pas, enService, maintenant);

  return {
    periode,
    dateDebut: debut.toISOString(),
    dateFin: fin.toISOString(),
    pas,
    alertes,
    hospitalisation: aLits
      ? {
        serie: debuts.map((t, i) => ({ debut: t.toISOString(), taux: taux[i]! })),
        entrees,
        sorties,
        dureeMoyenneJours: arrondi1(dureeBrute[0]?.jours),
      }
      : null,
    laboratoire: {
      demandes: demandesLabo,
      validees: valideesLabo,
      delaiMoyenHeures: arrondi1(delaiBrut[0]?.heures),
      serie: debuts.map((t) => ({ debut: t.toISOString(), nombre: parTranche.get(t.getTime()) ?? 0 })),
      examens: examens.map((e) => ({ libelle: e.libelle, nombre: n(e.nombre) })),
    },
    stock,
    rendezVous: {
      demandes: {
        recues: demandesRdv.reduce((a, l) => a + l._count._all, 0),
        acceptees: compte(demandesRdv, 'ACCEPTEE'),
        refusees: compte(demandesRdv, 'REFUSEE'),
        enAttente: compte(demandesRdv, 'EN_ATTENTE'),
        annulees: compte(demandesRdv, 'ANNULEE'),
      },
      venus: compte(rdv, 'PRESENT', 'EN_CONSULTATION', 'TERMINE'),
      absents: compte(rdv, 'ABSENT'),
      annules: compte(rdv, 'ANNULE', 'INTERROMPU'),
      aVenir: compte(rdv, 'PLANIFIE'),
    },
    teleconsultation: {
      faites: compte(tele, 'TERMINE', 'EN_CONSULTATION'),
      interrompues: compte(tele, 'INTERROMPU'),
      annulees: compte(tele, 'ANNULE', 'ABSENT'),
      remboursements: { nombre: remboursements._count._all, montantGnf: remboursements._sum.montantGnf ?? 0 },
    },
  };
}

// ── Lot 3 : l'affluence, l'origine des patients, l'equipe, l'argent (2026-12-14) ──
//
// Les medecins sont nommes : le directeur sait qui consulte combien. Les
// patients ne le sont jamais : une commune et un nombre, rien d'autre.

/** Les communes au-dela des dix premieres se regroupent. */
const COMMUNES_MAX = 10;
/** Au-dela, les medecins ne tiennent plus dans un graphique lisible. */
const MEDECINS_MAX = 20;

/** Les dix communes les plus representees ; les autres, et les communes inconnues, a part. */
export function regrouperCommunes(lignes: readonly { commune: string | null; nombre: number }[]): Pick<DetailsCliniqueView, 'communes' | 'autresCommunes' | 'communeInconnue'> {
  let communeInconnue = 0;
  const connues: { commune: string; nombre: number }[] = [];
  for (const l of lignes) {
    const c = (l.commune ?? '').trim();
    if (c) connues.push({ commune: c, nombre: l.nombre }); else communeInconnue += l.nombre;
  }
  connues.sort((a, b) => b.nombre - a.nombre || a.commune.localeCompare(b.commune, 'fr'));
  return {
    communes: connues.slice(0, COMMUNES_MAX),
    autresCommunes: connues.slice(COMMUNES_MAX).reduce((a, l) => a + l.nombre, 0),
    communeInconnue,
  };
}

export async function detailsClinique(idUtilisateur: string, periode: PeriodeFinances, date?: string): Promise<DetailsCliniqueView> {
  const idStructure = await etablissementDe(idUtilisateur, 'GESTION_FINANCES');
  const { debut, fin } = bornesPeriode(periode, date);
  const pas = PAS[periode];
  const tronque = pas === 'HEURE' ? 'hour' : pas === 'JOUR' ? 'day' : 'month';

  const [affluenceBrute, communesBrutes, medecinsBruts, accueilBrut, serieBrute, facturation, impayes] = await Promise.all([
    prisma.$queryRaw<{ jour: number; heure: number; nombre: bigint }[]>`
      SELECT EXTRACT(ISODOW FROM "ouvertLe")::int AS "jour", EXTRACT(HOUR FROM "ouvertLe")::int AS "heure", COUNT(*) AS "nombre"
      FROM "episodes_soins"
      WHERE "idStructure" = ${idStructure} AND "statut" <> 'ANNULE'
        AND "ouvertLe" >= ${debut} AND "ouvertLe" < ${fin}
      GROUP BY 1, 2`,
    // Une commune ecrite de deux facons (« Ratoma », « ratoma ») compte une fois.
    prisma.$queryRaw<{ commune: string | null; nombre: bigint }[]>`
      SELECT MIN(TRIM(pa."commune")) AS "commune", COUNT(*) AS "nombre"
      FROM "patients" pa
      WHERE pa."id" IN (
        SELECT "idPatient" FROM "episodes_soins"
        WHERE "idStructure" = ${idStructure} AND "statut" <> 'ANNULE'
          AND "ouvertLe" >= ${debut} AND "ouvertLe" < ${fin}
      )
      GROUP BY LOWER(TRIM(COALESCE(pa."commune", '')))`,
    // Le medecin d'une consultation : celui qui l'a validee, sinon le
    // responsable de la visite (a l'hopital, c'est lui qui la mene).
    prisma.$queryRaw<{ idMedecin: string | null; total: bigint; enLigne: bigint }[]>`
      SELECT COALESCE(c."idMedecinValideur", e."idResponsable") AS "idMedecin",
        COUNT(*) AS "total", COUNT(*) FILTER (WHERE c."enLigne") AS "enLigne"
      FROM "consultations" c JOIN "episodes_soins" e ON e."id" = c."idEpisode"
      WHERE e."idStructure" = ${idStructure} AND c."statut" <> 'ANNULEE'
        AND c."consulteeLE" >= ${debut} AND c."consulteeLE" < ${fin}
      GROUP BY 1`,
    prisma.$queryRaw<{ traitees: bigint; heures: number | null; dans24: bigint }[]>`
      SELECT COUNT(*) AS "traitees",
        AVG(EXTRACT(EPOCH FROM ("traiteeLe" - "creeLe"))) / 3600 AS "heures",
        COUNT(*) FILTER (WHERE "traiteeLe" - "creeLe" <= INTERVAL '24 hours') AS "dans24"
      FROM "demandes_rendez_vous"
      WHERE "idStructure" = ${idStructure} AND "traiteeLe" >= ${debut} AND "traiteeLe" < ${fin}`,
    prisma.$queryRaw<{ tranche: Date; montant: bigint | null }[]>`
      SELECT date_trunc(${tronque}, "creeLe") AS "tranche", SUM("montantGnf") AS "montant"
      FROM "encaissements_visite"
      WHERE "idStructure" = ${idStructure} AND "creeLe" >= ${debut} AND "creeLe" < ${fin}
        AND "statut" = 'CONFIRME' AND "annuleLe" IS NULL
      GROUP BY 1`,
    prisma.factureVisite.aggregate({
      where: { idStructure, creeLe: { gte: debut, lt: fin }, statut: { not: 'ANNULEE' } },
      _sum: { totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true },
    }),
    prisma.$queryRaw<{ nombre: bigint; montant: bigint | null }[]>`
      SELECT COUNT(*) AS "nombre", SUM("totalGnf" - "remiseGnf" - "partAssureurGnf" - "payeGnf") AS "montant"
      FROM "factures_visite"
      WHERE "idStructure" = ${idStructure} AND "statut" <> 'ANNULEE' AND "totalGnf" - "remiseGnf" - "partAssureurGnf" - "payeGnf" > 0`,
  ]);

  const affluence = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const l of affluenceBrute) {
    const jour = l.jour - 1;
    if (jour >= 0 && jour < 7 && l.heure >= 0 && l.heure < 24) affluence[jour]![l.heure] = n(l.nombre);
  }

  // Les noms des medecins : des comptes de l'etablissement, pas des patients.
  const ids = medecinsBruts.map((m) => m.idMedecin).filter((id): id is string => !!id);
  const comptes = ids.length
    ? await prisma.utilisateur.findMany({ where: { id: { in: ids } }, select: { id: true, prenom: true, nom: true } })
    : [];
  const nomDe = new Map(comptes.map((u) => [u.id, `${u.prenom} ${u.nom}`.trim()]));
  const medecins = medecinsBruts
    .filter((m) => m.idMedecin && nomDe.has(m.idMedecin))
    .map((m) => ({ nom: nomDe.get(m.idMedecin!)!, consultations: n(m.total), enLigne: n(m.enLigne) }))
    .sort((a, b) => b.consultations - a.consultations || a.nom.localeCompare(b.nom, 'fr'))
    .slice(0, MEDECINS_MAX);
  const sansMedecin = medecinsBruts.filter((m) => !m.idMedecin || !nomDe.has(m.idMedecin)).reduce((a, m) => a + n(m.total), 0);

  const parTranche = new Map(serieBrute.map((p) => [new Date(p.tranche).getTime(), n(p.montant)]));
  const f = facturation._sum;
  const reponses = accueilBrut[0];

  return {
    periode,
    dateDebut: debut.toISOString(),
    dateFin: fin.toISOString(),
    pas,
    affluence,
    ...regrouperCommunes(communesBrutes.map((c) => ({ commune: c.commune, nombre: n(c.nombre) }))),
    medecins,
    sansMedecin,
    accueil: { traitees: n(reponses?.traitees), delaiMoyenHeures: arrondi1(reponses?.heures), dansLes24h: n(reponses?.dans24) },
    argent: {
      serie: tranches(pas, debut, fin).map((t) => ({ debut: t.toISOString(), encaisseGnf: parTranche.get(t.getTime()) ?? 0 })),
      factureGnf: f.totalGnf ?? 0,
      remisesGnf: f.remiseGnf ?? 0,
      payePatientsGnf: f.payeGnf ?? 0,
      partAssureursGnf: f.partAssureurGnf ?? 0,
      resteGnf: Math.max(0, (f.totalGnf ?? 0) - (f.remiseGnf ?? 0) - (f.partAssureurGnf ?? 0) - (f.payeGnf ?? 0)),
      impayes: { nombreFactures: n(impayes[0]?.nombre), montantGnf: n(impayes[0]?.montant) },
    },
  };
}
