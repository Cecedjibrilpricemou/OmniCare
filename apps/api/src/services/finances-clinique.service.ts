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
  FinancesEtablissementView,
  ModePaiement,
  PeriodeFinances,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { ValidationError } from '../utils/app-error';
import { etablissementDe } from './tarifs-clinique.service';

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

export async function financesEtablissement(idUtilisateur: string, periode: PeriodeFinances, date?: string): Promise<FinancesEtablissementView> {
  const idStructure = await etablissementDe(idUtilisateur);
  const { debut, fin } = bornesPeriode(periode, date);
  const avant = periodePrecedente(periode, debut);
  const pas = PAS[periode];

  const dansLaPeriode = { idStructure, creeLe: { gte: debut, lt: fin } };
  const encaisse = { ...dansLaPeriode, statut: 'CONFIRME' as const, annuleLe: null };
  const tronque = pas === 'HEURE' ? 'hour' : pas === 'JOUR' ? 'day' : 'month';

  const [
    total, precedent, parMode, parCanal, parCaissierBrut, annulations, attente,
    facturation, parCategorie, impayes, serieBrute, caissesBrutes,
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
    enAttenteGnf: attente._sum.montantGnf ?? 0,
    facturation: {
      nombreFactures: facturation._count._all,
      factureGnf: f.totalGnf ?? 0,
      remisesGnf: f.remiseGnf ?? 0,
      resteGnf: Math.max(0, (f.totalGnf ?? 0) - (f.remiseGnf ?? 0) - (f.partAssureurGnf ?? 0) - (f.payeGnf ?? 0)),
    },
    parCategorie: parCategorie.map((c) => ({ categorie: c.categorie, montantGnf: c._sum.montantGnf ?? 0, nombre: c._count._all })).sort(parMontant),
    impayes: { nombreFactures: Number(impayes[0]?.nombre ?? 0), montantGnf: Number(impayes[0]?.montant ?? 0) },
    serie: tranches(pas, debut, fin).map((t) => ({ debut: t.toISOString(), encaisseGnf: parTranche.get(t.getTime()) ?? 0 })),
    pas,
    caisses,
  };
}
