// L'argent des cliniques, lot 4 : le tableau financier de l'administrateur
// (2026-12-04).
//
// **Lui seul voit l'argent.** Le caissier voit sa caisse, le medecin une coche
// « paye / non paye » ; l'administrateur voit tout l'etablissement, sur un
// jour, une semaine, un mois, un semestre ou une annee.
//
// **Ce qui compte comme encaisse** : un paiement confirme par l'operateur (ou
// recu au guichet), et pas annule. Une demande sur un telephone qui attend sa
// confirmation est montree a part ; elle n'est pas de l'argent.
//
// **L'heure** : la Guinee vit a l'heure UTC, sans heure d'ete. Les periodes
// se coupent donc en UTC, quel que soit le fuseau du serveur.
import type {
  CaisseDeLaPeriodeView,
  CreanceAssureurView,
  FinancesEtablissementView,
  ModePaiement,
  PeriodeFinances,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { NotFoundError, ValidationError } from '../utils/app-error';
import { identiteDocument } from './document-emetteur.service';
import { etablissementDe } from './tarifs-clinique.service';
import { heuresDe, type Heures } from './gardes.service';

const UTC = (a: number, m: number, j = 1, h = 0) => new Date(Date.UTC(a, m, j, h));

/** Debut inclus, fin exclue, de la periode qui contient `date` (AAAA-MM-JJ). */
export function bornesPeriode(periode: PeriodeFinances, date?: string): { debut: Date; fin: Date } {
  const ref = date ? new Date(`${date}T00:00:00.000Z`) : new Date();
  if (Number.isNaN(ref.getTime())) throw new ValidationError('Date invalide');
  const a = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const j = ref.getUTCDate();
  switch (periode) {
    case 'JOUR': return { debut: UTC(a, m, j), fin: UTC(a, m, j + 1) };
    case 'SEMAINE': {
      // La semaine commence le lundi.
      const decalage = (ref.getUTCDay() + 6) % 7;
      return { debut: UTC(a, m, j - decalage), fin: UTC(a, m, j - decalage + 7) };
    }
    case 'MOIS': return { debut: UTC(a, m), fin: UTC(a, m + 1) };
    case 'SEMESTRE': { const d = m < 6 ? 0 : 6; return { debut: UTC(a, d), fin: UTC(a, d + 6) }; }
    case 'ANNEE': return { debut: UTC(a, 0), fin: UTC(a + 1, 0) };
  }
}

/** La periode d'avant, de meme nature : la veille, la semaine d'avant... */
export function periodePrecedente(periode: PeriodeFinances, debut: Date): { debut: Date; fin: Date } {
  const veille = new Date(debut.getTime() - 86_400_000);
  return bornesPeriode(periode, veille.toISOString().slice(0, 10));
}

const PAS: Record<PeriodeFinances, FinancesEtablissementView['pas']> = {
  JOUR: 'HEURE', SEMAINE: 'JOUR', MOIS: 'JOUR', SEMESTRE: 'MOIS', ANNEE: 'MOIS',
};

/** Toutes les tranches de la periode, y compris celles a zero. */
export function tranches(pas: FinancesEtablissementView['pas'], debut: Date, fin: Date): Date[] {
  const sortie: Date[] = [];
  for (let t = new Date(debut); t < fin;) {
    sortie.push(t);
    t = pas === 'HEURE' ? new Date(t.getTime() + 3_600_000)
      : pas === 'JOUR' ? new Date(t.getTime() + 86_400_000)
        : UTC(t.getUTCFullYear(), t.getUTCMonth() + 1);
  }
  return sortie;
}

const nom = (u: { prenom: string; nom: string } | null | undefined) => (u ? `${u.prenom} ${u.nom}`.trim() : '');

// ── L'argent des equipes de jour et de nuit (2026-12-15) ────────────────
//
// **Un paiement compte pour l'equipe de l'heure ou il est encaisse**, comme
// aux pharmacies : de debutJour a debutNuit le jour, le reste la nuit. Pas
// d'apres l'equipe du caissier : un agent « des deux equipes », qui fait des
// heures en plus ou qui remplace, compte quand meme au bon endroit, et
// changer un agent d'equipe ne deplace aucun montant passe.
//
// Un paiement de 2 h du matin est de l'equipe de nuit, et compte dans la
// periode du jour ou il est fait (le 1er du mois s'il est fait le 1er).

/** L'equipe d'une heure de la journee (0 a 23, heure de Conakry). */
export function equipeDeLHeure(heure: number, h: Heures): 'JOUR' | 'NUIT' {
  return heure >= h.debutJour && heure < h.debutNuit ? 'JOUR' : 'NUIT';
}

type LigneHeure = { heure: number | bigint; nombre: bigint; montant: bigint | null };

async function argentDesEquipes(
  idStructure: string,
  periode: { debut: Date; fin: Date },
  avant: { debut: Date; fin: Date },
  pas: FinancesEtablissementView['pas'],
): Promise<FinancesEtablissementView['equipes']> {
  const tronque = pas === 'HEURE' ? 'hour' : pas === 'JOUR' ? 'day' : 'month';
  const [h, parTrancheEtHeure, precedent] = await Promise.all([
    heuresDe(idStructure),
    // Par tranche du graphique et par heure de la journee : au plus 24 lignes par tranche.
    prisma.$queryRaw<(LigneHeure & { tranche: Date })[]>`
      SELECT date_trunc(${tronque}, "creeLe") AS tranche, EXTRACT(HOUR FROM "creeLe")::int AS heure,
             COUNT(*) AS nombre, SUM("montantGnf") AS montant
      FROM "encaissements_visite"
      WHERE "idStructure" = ${idStructure} AND "creeLe" >= ${periode.debut} AND "creeLe" < ${periode.fin}
        AND "statut" = 'CONFIRME' AND "annuleLe" IS NULL
      GROUP BY 1, 2`,
    prisma.$queryRaw<LigneHeure[]>`
      SELECT EXTRACT(HOUR FROM "creeLe")::int AS heure, COUNT(*) AS nombre, SUM("montantGnf") AS montant
      FROM "encaissements_visite"
      WHERE "idStructure" = ${idStructure} AND "creeLe" >= ${avant.debut} AND "creeLe" < ${avant.fin}
        AND "statut" = 'CONFIRME' AND "annuleLe" IS NULL
      GROUP BY 1`,
  ]);
  const cumul = {
    JOUR: { equipe: 'JOUR' as const, encaisseGnf: 0, nombre: 0, encaissePrecedentGnf: 0 },
    NUIT: { equipe: 'NUIT' as const, encaisseGnf: 0, nombre: 0, encaissePrecedentGnf: 0 },
  };
  const parTranche = new Map<number, { jourGnf: number; nuitGnf: number }>();
  for (const l of parTrancheEtHeure ?? []) {
    const equipe = equipeDeLHeure(Number(l.heure), h);
    const montant = Number(l.montant ?? 0);
    cumul[equipe].encaisseGnf += montant;
    cumul[equipe].nombre += Number(l.nombre);
    const cle = new Date(l.tranche).getTime();
    const point = parTranche.get(cle) ?? { jourGnf: 0, nuitGnf: 0 };
    if (equipe === 'JOUR') point.jourGnf += montant; else point.nuitGnf += montant;
    parTranche.set(cle, point);
  }
  for (const l of precedent ?? []) cumul[equipeDeLHeure(Number(l.heure), h)].encaissePrecedentGnf += Number(l.montant ?? 0);
  return {
    debutJour: h.debutJour,
    debutNuit: h.debutNuit,
    parEquipe: [cumul.JOUR, cumul.NUIT],
    serie: tranches(pas, periode.debut, periode.fin).map((t) => ({
      debut: t.toISOString(), ...(parTranche.get(t.getTime()) ?? { jourGnf: 0, nuitGnf: 0 }),
    })),
  };
}

export async function financesEtablissement(idUtilisateur: string, periode: PeriodeFinances, date?: string): Promise<FinancesEtablissementView> {
  const idStructure = await etablissementDe(idUtilisateur, 'GESTION_FINANCES');
  const assureurs = creancesAssureurs(idStructure);
  const { debut, fin } = bornesPeriode(periode, date);
  const avant = periodePrecedente(periode, debut);
  const pas = PAS[periode];

  const dansLaPeriode = { idStructure, creeLe: { gte: debut, lt: fin } };
  const encaisse = { ...dansLaPeriode, statut: 'CONFIRME' as const, annuleLe: null };
  const tronque = pas === 'HEURE' ? 'hour' : pas === 'JOUR' ? 'day' : 'month';

  const [
    total, precedent, parMode, parCanal, parCaissierBrut, annulations, attente,
    facturation, parCategorie, impayes, serieBrute, caissesBrutes, rendus,
  ] = await Promise.all([
    prisma.encaissementVisite.aggregate({ where: encaisse, _sum: { montantGnf: true }, _count: { _all: true } }),
    prisma.encaissementVisite.aggregate({
      where: { idStructure, creeLe: { gte: avant.debut, lt: avant.fin }, statut: 'CONFIRME', annuleLe: null },
      _sum: { montantGnf: true },
    }),
    prisma.encaissementVisite.groupBy({ by: ['modePaiement'], where: encaisse, _sum: { montantGnf: true }, _count: { _all: true } }),
    prisma.encaissementVisite.groupBy({ by: ['canal'], where: encaisse, _sum: { montantGnf: true }, _count: { _all: true } }),
    prisma.encaissementVisite.groupBy({ by: ['idCaissier'], where: encaisse, _sum: { montantGnf: true }, _count: { _all: true } }),
    prisma.encaissementVisite.aggregate({
      where: { ...dansLaPeriode, statut: 'CONFIRME', annuleLe: { not: null } },
      _sum: { montantGnf: true }, _count: { _all: true },
    }),
    prisma.encaissementVisite.aggregate({ where: { ...dansLaPeriode, statut: 'EN_ATTENTE' }, _sum: { montantGnf: true } }),
    prisma.factureVisite.aggregate({
      where: { ...dansLaPeriode, statut: { not: 'ANNULEE' } },
      _sum: { totalGnf: true, remiseGnf: true, payeGnf: true, partAssureurGnf: true }, _count: { _all: true },
    }),
    prisma.ligneFactureVisite.groupBy({
      by: ['categorie'],
      where: { ajouteeLe: { gte: debut, lt: fin }, annuleeLe: null, facture: { idStructure, statut: { not: 'ANNULEE' } } },
      _sum: { montantGnf: true }, _count: { _all: true },
    }),
    prisma.$queryRaw<{ nombre: bigint; montant: bigint | null }[]>`
      SELECT COUNT(*) AS nombre, SUM("totalGnf" - "remiseGnf" - "partAssureurGnf" - "payeGnf") AS montant
      FROM "factures_visite"
      WHERE "idStructure" = ${idStructure} AND "statut" <> 'ANNULEE' AND "totalGnf" - "remiseGnf" - "partAssureurGnf" - "payeGnf" > 0`,
    prisma.$queryRaw<{ tranche: Date; montant: bigint | null }[]>`
      SELECT date_trunc(${tronque}, "creeLe") AS tranche, SUM("montantGnf") AS montant
      FROM "encaissements_visite"
      WHERE "idStructure" = ${idStructure} AND "creeLe" >= ${debut} AND "creeLe" < ${fin}
        AND "statut" = 'CONFIRME' AND "annuleLe" IS NULL
      GROUP BY 1`,
    prisma.sessionCaisse.findMany({
      where: { idStructure, ouverteLe: { gte: debut, lt: fin } },
      select: {
        id: true, statut: true, ouverteLe: true, clotureeLe: true, ecartGnf: true, motifEcart: true,
        utilisateur: { select: { prenom: true, nom: true } },
      },
      orderBy: { ouverteLe: 'desc' },
      take: 100,
    }),
    // Lot 7c : le trop-percu rendu aux patients.
    prisma.renduVisite.aggregate({ where: dansLaPeriode, _sum: { montantGnf: true }, _count: { _all: true } }),
  ]);

  // Les noms des caissiers, et ce que chaque caisse a encaisse.
  const idsCaissiers = parCaissierBrut.map((c) => c.idCaissier).filter((id): id is string => !!id);
  const idsCaisses = caissesBrutes.map((c) => c.id);
  const [caissiers, parCaisse] = await Promise.all([
    idsCaissiers.length
      ? prisma.utilisateur.findMany({ where: { id: { in: idsCaissiers } }, select: { id: true, prenom: true, nom: true } })
      : Promise.resolve([]),
    idsCaisses.length
      ? prisma.encaissementVisite.groupBy({
        by: ['idSession'], where: { idSession: { in: idsCaisses }, statut: 'CONFIRME', annuleLe: null }, _sum: { montantGnf: true },
      })
      : Promise.resolve([]),
  ]);
  const nomDe = new Map(caissiers.map((u) => [u.id, nom(u)]));
  const encaisseDe = new Map(parCaisse.map((c) => [c.idSession, c._sum.montantGnf ?? 0]));

  const parTranche = new Map(serieBrute.map((p) => [new Date(p.tranche).getTime(), Number(p.montant ?? 0)]));
  const caisses: CaisseDeLaPeriodeView[] = caissesBrutes.map((c) => ({
    id: c.id,
    caissier: nom(c.utilisateur),
    statut: c.statut as CaisseDeLaPeriodeView['statut'],
    ouverteLe: c.ouverteLe.toISOString(),
    clotureeLe: c.clotureeLe?.toISOString() ?? null,
    encaisseGnf: encaisseDe.get(c.id) ?? 0,
    ecartGnf: c.ecartGnf,
    motifEcart: c.motifEcart,
  }));
  const parMontant = <T extends { montantGnf: number }>(a: T, b: T) => b.montantGnf - a.montantGnf;
  const f = facturation._sum;
  const equipes = await argentDesEquipes(idStructure, { debut, fin }, avant, pas);

  return {
    periode,
    dateDebut: debut.toISOString(),
    dateFin: fin.toISOString(),
    encaisseGnf: total._sum.montantGnf ?? 0,
    nombreEncaissements: total._count._all,
    encaissePrecedentGnf: precedent._sum.montantGnf ?? 0,
    parMode: parMode.map((m) => ({ modePaiement: m.modePaiement as ModePaiement, montantGnf: m._sum.montantGnf ?? 0, nombre: m._count._all })).sort(parMontant),
    parCanal: parCanal.map((c) => ({ canal: c.canal, montantGnf: c._sum.montantGnf ?? 0, nombre: c._count._all })).sort(parMontant),
    parCaissier: parCaissierBrut.map((c) => ({
      caissier: c.idCaissier ? (nomDe.get(c.idCaissier) ?? '') : null, montantGnf: c._sum.montantGnf ?? 0, nombre: c._count._all,
    })).sort(parMontant),
    annulations: { nombre: annulations._count._all, montantGnf: annulations._sum.montantGnf ?? 0 },
    rendus: { nombre: rendus._count._all, montantGnf: rendus._sum.montantGnf ?? 0 },
    enAttenteGnf: attente._sum.montantGnf ?? 0,
    facturation: {
      nombreFactures: facturation._count._all,
      factureGnf: f.totalGnf ?? 0,
      remisesGnf: f.remiseGnf ?? 0,
      resteGnf: Math.max(0, (f.totalGnf ?? 0) - (f.remiseGnf ?? 0) - (f.partAssureurGnf ?? 0) - (f.payeGnf ?? 0)),
      partAssureursGnf: f.partAssureurGnf ?? 0,
    },
    assureurs: await assureurs,
    parCategorie: parCategorie.map((c) => ({ categorie: c.categorie, montantGnf: c._sum.montantGnf ?? 0, nombre: c._count._all })).sort(parMontant),
    impayes: { nombreFactures: Number(impayes[0]?.nombre ?? 0), montantGnf: Number(impayes[0]?.montant ?? 0) },
    serie: tranches(pas, debut, fin).map((t) => ({ debut: t.toISOString(), encaisseGnf: parTranche.get(t.getTime()) ?? 0 })),
    pas,
    caisses,
    equipes,
  };
}

// ── Lot 5b : le recouvrement aupres des assureurs (2026-12-04) ──────────

/**
 * Ce que chaque assureur doit a l'etablissement, a ce jour : la somme de ses
 * parts sur les factures non annulees, moins ce qu'il a verse. Le plus gros
 * reste du en tete : c'est ce que l'administrateur vient regarder.
 */
export async function creancesAssureurs(idStructure: string): Promise<CreanceAssureurView[]> {
  const [parts, versements] = await Promise.all([
    prisma.factureVisite.groupBy({
      by: ['idAssureur'],
      where: { idStructure, statut: { not: 'ANNULEE' }, idAssureur: { not: null } },
      _sum: { partAssureurGnf: true },
      _count: { _all: true },
    }),
    prisma.reglementAssureur.groupBy({
      by: ['idAssureur'],
      where: { idStructure },
      _sum: { montantGnf: true },
      _max: { creeLe: true },
    }),
  ]);
  const ids = [...new Set([
    ...parts.map((p) => p.idAssureur).filter((id): id is string => !!id),
    ...versements.map((v) => v.idAssureur),
  ])];
  if (ids.length === 0) return [];
  const noms = new Map((await prisma.assureur.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true } })).map((a) => [a.id, a.nom]));
  const parPart = new Map(parts.map((p) => [p.idAssureur, p]));
  const parVersement = new Map(versements.map((v) => [v.idAssureur, v]));
  return ids
    .map((id) => {
      const p = parPart.get(id);
      const v = parVersement.get(id);
      const facture = p?._sum.partAssureurGnf ?? 0;
      const verse = v?._sum.montantGnf ?? 0;
      return {
        idAssureur: id,
        assureur: noms.get(id) ?? '',
        nombreFactures: p?._count._all ?? 0,
        factureGnf: facture,
        verseGnf: verse,
        resteGnf: facture - verse,
        dernierVersementLe: v?._max.creeLe?.toISOString() ?? null,
      };
    })
    .sort((a, b) => b.resteGnf - a.resteGnf);
}

const echapper = (v: string | null | undefined) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const gnf = (n: number) => new Intl.NumberFormat('fr-FR').format(n).replace(/\u202f|\u00a0/g, ' ');

/**
 * Les actes d'une facture, pour le bordereau. **Les examens de laboratoire ne
 * sont pas nommes** : un nom d'examen peut dire la maladie, et l'assureur ne
 * lit aucun dossier medical. Il voit « Examens de laboratoire (3) ».
 */
export function actesDuBordereau(lignes: readonly { libelle: string; quantite: number; source: string }[]): string {
  const actes = lignes.filter((l) => l.source !== 'EXAMEN').map((l) => (l.quantite > 1 ? `${l.libelle} x${l.quantite}` : l.libelle));
  const examens = lignes.filter((l) => l.source === 'EXAMEN').length;
  if (examens > 0) actes.push(`Examens de laboratoire (${examens})`);
  return actes.join(', ');
}

/**
 * Le bordereau mensuel d'un assureur : les factures du mois ou il a pris une
 * part, a imprimer ou enregistrer en PDF, puis a lui envoyer. Le mois se coupe
 * a l'heure de Conakry (UTC).
 */
export async function bordereauAssureur(idUtilisateur: string, idAssureur: string, mois: string): Promise<string> {
  const idStructure = await etablissementDe(idUtilisateur, 'GESTION_FINANCES');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mois)) throw new ValidationError('Le mois s ecrit AAAA-MM');
  const { debut, fin } = bornesPeriode('MOIS', `${mois}-01`);
  const assureur = await prisma.assureur.findUnique({ where: { id: idAssureur }, select: { nom: true, code: true } });
  if (!assureur) throw new NotFoundError('Assureur introuvable');

  const factures = await prisma.factureVisite.findMany({
    where: { idStructure, idAssureur, statut: { not: 'ANNULEE' }, creeLe: { gte: debut, lt: fin } },
    select: {
      numero: true, creeLe: true, totalGnf: true, remiseGnf: true, partAssureurGnf: true, numeroAssure: true, tauxAssurancePourcent: true,
      patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
      lignes: { where: { annuleeLe: null }, select: { libelle: true, quantite: true, source: true }, orderBy: { ajouteeLe: 'asc' } },
    },
    orderBy: { creeLe: 'asc' },
  });
  const identite = await identiteDocument(idStructure);
  const total = factures.reduce((t, x) => ({
    facture: t.facture + x.totalGnf - x.remiseGnf,
    assureur: t.assureur + x.partAssureurGnf,
  }), { facture: 0, assureur: 0 });
  const libelleMois = debut.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const lignes = factures.map((x) => `<tr>
<td>${echapper(x.numero)}</td><td>${x.creeLe.toLocaleDateString('fr-FR', { timeZone: 'UTC' })}</td>
<td>${echapper(x.patient.utilisateur.prenom)} ${echapper(x.patient.utilisateur.nom)}</td><td>${echapper(x.numeroAssure)}</td>
<td>${echapper(actesDuBordereau(x.lignes))}</td>
<td class="m">${gnf(x.totalGnf - x.remiseGnf)}</td><td class="m">${x.tauxAssurancePourcent ?? ''} %</td>
<td class="m"><strong>${gnf(x.partAssureurGnf)}</strong></td><td class="m">${gnf(Math.max(0, x.totalGnf - x.remiseGnf - x.partAssureurGnf))}</td>
</tr>`).join('');

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Bordereau ${echapper(assureur.nom)} ${echapper(mois)}</title>
<style>
  body{font-family:Arial,sans-serif;margin:12mm;color:#000;font-size:11px}
  h1{font-size:17px;margin:0 0 2px} h2{font-size:13px;margin:0 0 10px;font-weight:400}
  .entete{display:flex;justify-content:space-between;gap:16px;margin-bottom:12px} .p{color:#333}
  table{width:100%;border-collapse:collapse} th,td{border:1px solid #999;padding:4px 5px;text-align:left;vertical-align:top}
  th{background:#eee} .m{text-align:right;white-space:nowrap} tfoot td{font-weight:700;background:#f5f5f5}
  .signature{margin-top:28px;display:flex;justify-content:space-between} .signature div{width:45%;border-top:1px solid #000;padding-top:4px}
  @media print{body{margin:8mm} @page{size:A4 landscape;margin:8mm}}
</style></head><body>
<div class="entete">
  <div><h1>${echapper(identite.nom)}</h1>${identite.ligneEntete ? `<div class="p">${echapper(identite.ligneEntete)}</div>` : ''}
  ${identite.telephone ? `<div class="p">Tel. ${echapper(identite.telephone)}</div>` : ''}
  ${identite.emailContact ? `<div class="p">${echapper(identite.emailContact)}</div>` : ''}</div>
  <div><h1>Bordereau de tiers payant</h1><h2>${echapper(assureur.nom)} (${echapper(assureur.code)}) — ${echapper(libelleMois)}</h2>
  <div class="p">Edite le ${new Date().toLocaleDateString('fr-FR', { timeZone: 'UTC' })} · ${factures.length} facture(s)</div></div>
</div>
<table>
<thead><tr><th>Facture</th><th>Date</th><th>Patient</th><th>N° assure</th><th>Actes</th><th class="m">Montant (GNF)</th><th class="m">Taux</th><th class="m">Part assureur (GNF)</th><th class="m">Part patient (GNF)</th></tr></thead>
<tbody>${lignes || '<tr><td colspan="9">Aucune facture ce mois-ci.</td></tr>'}</tbody>
<tfoot><tr><td colspan="5">Total</td><td class="m">${gnf(total.facture)}</td><td></td><td class="m">${gnf(total.assureur)}</td><td class="m">${gnf(Math.max(0, total.facture - total.assureur))}</td></tr></tfoot>
</table>
<p><strong>Montant a regler par ${echapper(assureur.nom)} : ${gnf(total.assureur)} GNF</strong></p>
<div class="signature"><div>Cachet et signature de l'etablissement</div><div>Visa de l'assureur</div></div>
<p class="p">${echapper(identite.copyright)}</p>
</body></html>`;
}
