// services/bilan-argent.service.ts — les bilans des structures (2026-12-31).
//
// Ce que chaque structure a encaisse par paiement mobile sur la plateforme,
// sur un mois, un trimestre ou une annee : la base des reversements de fin de
// mois. Lecture seule : rien n'est verse ni arrete ici.
//
// Un bilan additionne les mois de la periode, structure par structure :
//   - ce qui a ete arrete (le releve fige du mois) ;
//   - plus ce qui ne l'est pas encore, calcule comme le releve provisoire :
//     encaisse - rendu par mobile money - commission + regularisations.
// Une regularisation en attente compte une fois, dans le mois ou elle a ete
// saisie. Les paiements demo, les especes au guichet et le QR marchand n'y
// entrent pas (voir argent.service).
import type {
  BilanLigneStructureView, BilanMoisView, BilanSourceView, BilanStructureView, BilanStructuresView, BilanTypeView,
  ChiffresBilanView, LigneReleveView, SourcePaiementEnLigne, TypePeriodeBilan, TypeStructure,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { NotFoundError, ValidationError } from '../utils/app-error';
import { historiqueComplet, lignesAvecCommission, moisDe, paiementsEntre, parJour } from './argent.service';

export interface PeriodeBilan {
  type: TypePeriodeBilan;
  mois: string[];
  debut: Date;
  fin: Date;
}

const moisUtc = (annee: number, index: number) => new Date(Date.UTC(annee, index, 1));

/** Le premier instant du mois suivant : le mois est fini une fois passe. */
function finDuMois(mois: string): Date {
  return moisUtc(Number(mois.slice(0, 4)), Number(mois.slice(5, 7)));
}

/** AAAA-MM, AAAA-T1 a AAAA-T4, ou AAAA. */
export function periodeBilan(periode: string): PeriodeBilan {
  const p = String(periode ?? '').trim();
  let annee: number;
  let premier: number;
  let nombre: number;
  let type: TypePeriodeBilan;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(p))) {
    annee = Number(m[1]); premier = Number(m[2]) - 1; nombre = 1; type = 'MOIS';
  } else if ((m = /^(\d{4})-T([1-4])$/.exec(p))) {
    annee = Number(m[1]); premier = (Number(m[2]) - 1) * 3; nombre = 3; type = 'TRIMESTRE';
  } else if ((m = /^(\d{4})$/.exec(p))) {
    annee = Number(m[1]); premier = 0; nombre = 12; type = 'ANNEE';
  } else {
    throw new ValidationError('Periode invalide : AAAA-MM, AAAA-T1 a AAAA-T4, ou AAAA');
  }
  const mois = Array.from({ length: nombre }, (_, i) => moisDe(moisUtc(annee, premier + i)));
  return { type, mois, debut: moisUtc(annee, premier), fin: moisUtc(annee, premier + nombre) };
}

const zero = (): ChiffresBilanView => ({ paiements: 0, encaisseGnf: 0, rembourseGnf: 0, commissionGnf: 0, regularisationGnf: 0, aReverserGnf: 0 });

function ajouter(a: ChiffresBilanView, b: ChiffresBilanView): void {
  a.paiements += b.paiements; a.encaisseGnf += b.encaisseGnf; a.rembourseGnf += b.rembourseGnf;
  a.commissionGnf += b.commissionGnf; a.regularisationGnf += b.regularisationGnf; a.aReverserGnf += b.aReverserGnf;
}

const chiffres = (c: ChiffresBilanView): ChiffresBilanView => ({
  paiements: c.paiements, encaisseGnf: c.encaisseGnf, rembourseGnf: c.rembourseGnf,
  commissionGnf: c.commissionGnf, regularisationGnf: c.regularisationGnf, aReverserGnf: c.aReverserGnf,
});

/** Une case : une structure, un mois. */
interface Case extends ChiffresBilanView {
  /** Il y a de l'argent pas encore arrete dans ce mois. */
  enAttente: boolean;
}

interface Calcul {
  structures: Map<string, { nom: string; type: TypeStructure; compteRenseigne: boolean }>;
  /** idStructure -> mois -> case. */
  cases: Map<string, Map<string, Case>>;
  /** Les lignes pas encore arretees, avec leur commission. */
  provisoires: Map<string, LigneReleveView[]>;
  /** Les structures qui ont au moins un releve arrete dans la periode. */
  avecArrete: Set<string>;
}

function laCase(calcul: Calcul, idStructure: string, mois: string): Case {
  let parMois = calcul.cases.get(idStructure);
  if (!parMois) { parMois = new Map(); calcul.cases.set(idStructure, parMois); }
  let c = parMois.get(mois);
  if (!c) { c = { ...zero(), enAttente: false }; parMois.set(mois, c); }
  return c;
}

async function calculer(p: PeriodeBilan, idStructure?: string): Promise<Calcul> {
  const filtre = idStructure ? { idStructure } : {};
  const [arretes, paiements, regs, historique] = await Promise.all([
    prisma.releveMensuel.findMany({
      where: { mois: { in: p.mois }, ...filtre },
      select: {
        id: true, idStructure: true, mois: true, encaisseGnf: true, rembourseGnf: true, commissionGnf: true,
        regularisationGnf: true, aReverserGnf: true, _count: { select: { lignes: true } },
      },
    }),
    paiementsEntre(p.debut, p.fin, idStructure),
    prisma.regularisationReleve.findMany({
      where: { idReleve: null, creeLe: { gte: p.debut, lt: p.fin }, ...filtre },
      select: { idStructure: true, montantGnf: true, creeLe: true },
    }),
    historiqueComplet(),
  ]);

  const ids = [...new Set([...arretes.map((a) => a.idStructure), ...paiements.map((x) => x.idStructure), ...regs.map((r) => r.idStructure)])];
  const lues = ids.length === 0 ? [] : await prisma.structureSante.findMany({
    where: { id: { in: ids } },
    select: { id: true, nom: true, type: true, compteReversement: { select: { numeroMobileMoney: true } } },
  });
  const calcul: Calcul = {
    structures: new Map(lues.map((s) => [s.id, { nom: s.nom, type: s.type as TypeStructure, compteRenseigne: !!s.compteReversement?.numeroMobileMoney }])),
    cases: new Map(),
    provisoires: new Map(),
    avecArrete: new Set(arretes.map((a) => a.idStructure)),
  };

  for (const a of arretes) {
    ajouter(laCase(calcul, a.idStructure, a.mois), {
      paiements: a._count.lignes, encaisseGnf: a.encaisseGnf, rembourseGnf: a.rembourseGnf, commissionGnf: a.commissionGnf,
      regularisationGnf: a.regularisationGnf, aReverserGnf: a.aReverserGnf,
    });
  }

  for (const [id, s] of calcul.structures) {
    const lignes = lignesAvecCommission(paiements.filter((x) => x.idStructure === id), historique, s.type);
    calcul.provisoires.set(id, lignes);
    for (const l of lignes) {
      const c = laCase(calcul, id, String(l.jour).slice(0, 7));
      ajouter(c, {
        paiements: 1, encaisseGnf: l.montantGnf, rembourseGnf: l.rembourseGnf, commissionGnf: l.commissionGnf,
        regularisationGnf: 0, aReverserGnf: l.montantGnf - l.rembourseGnf - l.commissionGnf,
      });
      c.enAttente = true;
    }
  }

  for (const r of regs) {
    if (!calcul.structures.has(r.idStructure)) continue;
    const c = laCase(calcul, r.idStructure, moisDe(r.creeLe));
    ajouter(c, { ...zero(), regularisationGnf: r.montantGnf, aReverserGnf: r.montantGnf });
    c.enAttente = true;
  }
  return calcul;
}

/** Un mois est provisoire s'il n'est pas fini, ou s'il garde de l'argent pas encore arrete. */
function moisProvisoire(mois: string, c: Case | undefined, maintenant: Date): boolean {
  return finDuMois(mois) > maintenant || !!c?.enAttente;
}

function ligneStructure(calcul: Calcul, id: string, p: PeriodeBilan, maintenant: Date): BilanLigneStructureView {
  const s = calcul.structures.get(id)!;
  const total = zero();
  const parMois = calcul.cases.get(id) ?? new Map<string, Case>();
  for (const c of parMois.values()) ajouter(total, c);
  return {
    idStructure: id, nomStructure: s.nom, typeStructure: s.type, compteRenseigne: s.compteRenseigne,
    provisoire: p.mois.some((m) => moisProvisoire(m, parMois.get(m), maintenant)),
    ...total,
  };
}

export async function bilanStructures(periode: string, maintenant = new Date()): Promise<BilanStructuresView> {
  const p = periodeBilan(periode);
  const calcul = await calculer(p);
  const structures = [...calcul.structures.keys()]
    .map((id) => ligneStructure(calcul, id, p, maintenant))
    .sort((a, b) => b.aReverserGnf - a.aReverserGnf || a.nomStructure.localeCompare(b.nomStructure));

  const total = zero();
  const types = new Map<TypeStructure, BilanTypeView>();
  for (const s of structures) {
    ajouter(total, s);
    let t = types.get(s.typeStructure);
    if (!t) { t = { typeStructure: s.typeStructure, structures: 0, ...zero() }; types.set(s.typeStructure, t); }
    t.structures += 1;
    ajouter(t, s);
  }

  return {
    periode, type: p.type, mois: p.mois,
    provisoire: p.mois.some((m) => finDuMois(m) > maintenant) || structures.some((s) => s.provisoire),
    total,
    parType: [...types.values()].sort((a, b) => b.encaisseGnf - a.encaisseGnf),
    structures,
  };
}

export async function bilanStructure(idStructure: string, periode: string, maintenant = new Date()): Promise<BilanStructureView> {
  const p = periodeBilan(periode);
  const s = await prisma.structureSante.findUnique({
    where: { id: idStructure },
    select: { id: true, nom: true, type: true, compteReversement: { select: { numeroMobileMoney: true } } },
  });
  if (!s) throw new NotFoundError('Structure introuvable');

  const calcul = await calculer(p, idStructure);
  if (!calcul.structures.has(idStructure)) {
    calcul.structures.set(idStructure, { nom: s.nom, type: s.type as TypeStructure, compteRenseigne: !!s.compteReversement?.numeroMobileMoney });
  }

  // Les lignes arretees, pour le detail par origine et par jour.
  const arretees = calcul.avecArrete.has(idStructure)
    ? await prisma.ligneReleve.findMany({
      where: { releve: { idStructure, mois: { in: p.mois } } },
      select: { source: true, jour: true, montantGnf: true, rembourseGnf: true, commissionGnf: true, releve: { select: { mois: true } } },
    })
    : [];
  const lignes: Array<Pick<LigneReleveView, 'source' | 'jour' | 'montantGnf' | 'rembourseGnf' | 'commissionGnf'>> = [
    ...arretees.map((l) => ({ source: l.source as SourcePaiementEnLigne, jour: l.jour.toISOString(), montantGnf: l.montantGnf, rembourseGnf: l.rembourseGnf, commissionGnf: l.commissionGnf })),
    ...(calcul.provisoires.get(idStructure) ?? []),
  ];

  const sources = new Map<SourcePaiementEnLigne, BilanSourceView>();
  for (const l of lignes) {
    let t = sources.get(l.source);
    if (!t) { t = { source: l.source, paiements: 0, encaisseGnf: 0, rembourseGnf: 0, commissionGnf: 0 }; sources.set(l.source, t); }
    t.paiements += 1; t.encaisseGnf += l.montantGnf; t.rembourseGnf += l.rembourseGnf; t.commissionGnf += l.commissionGnf;
  }

  const cases = calcul.cases.get(idStructure) ?? new Map<string, Case>();
  const parMois: BilanMoisView[] = p.mois.map((m) => {
    const c = cases.get(m);
    return { mois: m, provisoire: moisProvisoire(m, c, maintenant), ...(c ? chiffres(c) : zero()) };
  });

  return {
    periode, type: p.type, mois: p.mois,
    structure: ligneStructure(calcul, idStructure, p, maintenant),
    parSource: [...sources.values()].sort((a, b) => b.encaisseGnf - a.encaisseGnf),
    parMois,
    parJour: p.type === 'MOIS' ? parJour(lignes.map((l) => ({ ...l, idSource: '', tauxBp: 0 }))) : [],
  };
}
