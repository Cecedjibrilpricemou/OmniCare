// services/releve.service.ts — la releve des equipes de soins (les cliniques,
// lot 8b, 2026-12-04).
//
// Deux equipes, jour et nuit, aux heures fixees par l'administrateur (heure de
// Conakry, qui est UTC). En fin de garde, un soignant ecrit une releve par
// patient ; l'equipe qui arrive la lit avec ce qui n'a pas ete fait, et clique
// « pris connaissance ». Releves et lectures sont en ajout seul. Comme le plan
// de soins : les soignants seulement, dans leur perimetre de services.
import { Prisma, Role } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type {
  EcrireReleveDto,
  EquipeSoins,
  EquipesSoinsDto,
  EquipesSoinsView,
  GardeView,
  ReleveEquipeView,
  RelevesSejourView,
  ReleveView,
} from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { creneauxEntre, dansLePerimetre, nomsDe, soignantDe } from './plan-soins.service';

const HEURE_MS = 3_600_000;
const JOUR_MS = 24 * HEURE_MS;
const PAR_DEFAUT = { debutJour: 7, debutNuit: 19 } as const;
/** La releve se lit pendant que le patient est la. */
const STATUTS_RELEVE = ['A_INSTALLER', 'EN_COURS', 'SORTIE_DECIDEE'] as const;
/** Ce que montre l'historique d'un patient : les dernieres gardes. */
const HISTORIQUE = 6;

type Heures = { debutJour: number; debutNuit: number };
export type Garde = { equipe: EquipeSoins; debut: Date; fin: Date };

/** La garde a un instant donne : le jour de debutJour a debutNuit, la nuit ensuite jusqu'au matin. */
export function gardeA(t: Date, h: Heures): Garde {
  const minuit = Math.floor(t.getTime() / JOUR_MS) * JOUR_MS;
  const jour = minuit + h.debutJour * HEURE_MS;
  const nuit = minuit + h.debutNuit * HEURE_MS;
  const x = t.getTime();
  if (x >= jour && x < nuit) return { equipe: 'JOUR', debut: new Date(jour), fin: new Date(nuit) };
  if (x >= nuit) return { equipe: 'NUIT', debut: new Date(nuit), fin: new Date(jour + JOUR_MS) };
  return { equipe: 'NUIT', debut: new Date(nuit - JOUR_MS), fin: new Date(jour) };
}

export function gardePrecedente(g: Garde, h: Heures): Garde {
  return gardeA(new Date(g.debut.getTime() - 1), h);
}

const vueGarde = (g: Garde): GardeView => ({ equipe: g.equipe, debut: g.debut.toISOString(), fin: g.fin.toISOString() });

async function heuresDe(idStructure: string): Promise<Heures> {
  const r = await prisma.equipesSoins.findUnique({ where: { idStructure }, select: { debutJour: true, debutNuit: true } });
  return r ?? { ...PAR_DEFAUT };
}

async function structureDe(user: JwtPayload): Promise<string> {
  if (user.role === Role.ADMIN_STRUCTURE) {
    const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
    if (!u?.idStructure) throw new ForbiddenError('Aucun etablissement rattache a votre compte');
    return u.idStructure;
  }
  return (await soignantDe(user)).idStructure;
}

function vueEquipes(h: Heures, maintenant: Date): EquipesSoinsView {
  const actuelle = gardeA(maintenant, h);
  return { ...h, actuelle: vueGarde(actuelle), precedente: vueGarde(gardePrecedente(actuelle, h)) };
}

// ── Les heures des equipes ──────────────────────────────────────────────

export async function lireEquipes(user: JwtPayload): Promise<EquipesSoinsView> {
  return vueEquipes(await heuresDe(await structureDe(user)), new Date());
}

export async function enregistrerEquipes(user: JwtPayload, dto: EquipesSoinsDto): Promise<EquipesSoinsView> {
  if (user.role !== Role.ADMIN_STRUCTURE) throw new ForbiddenError("Reserve a l'administrateur de l'etablissement");
  if (!(dto.debutJour < dto.debutNuit)) throw new ValidationError("L'equipe de jour commence avant celle de nuit");
  const idStructure = await structureDe(user);
  const h = { debutJour: dto.debutJour, debutNuit: dto.debutNuit };
  await prisma.equipesSoins.upsert({
    where: { idStructure },
    create: { idStructure, ...h, idModifiePar: user.userId },
    update: { ...h, idModifiePar: user.userId },
  });
  return vueEquipes(h, new Date());
}

// ── Les releves ─────────────────────────────────────────────────────────

const SELECTION_RELEVE = {
  id: true, equipe: true, debutEquipe: true, texte: true, idAuteur: true, creeLe: true,
  _count: { select: { lectures: true } },
} as const;

type ReleveLue = Prisma.ReleveSoinsGetPayload<{ select: typeof SELECTION_RELEVE }>;

function vueReleve(r: ReleveLue, nom: Map<string, string>, lues: Set<string>): ReleveView {
  return {
    id: r.id, equipe: r.equipe as EquipeSoins, debutEquipe: r.debutEquipe.toISOString(), texte: r.texte,
    auteur: nom.get(r.idAuteur) ?? '', creeLe: r.creeLe.toISOString(),
    lectures: r._count.lectures, luParMoi: lues.has(r.id),
  };
}

async function luesPar(idUtilisateur: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const l = await prisma.lectureReleve.findMany({ where: { idUtilisateur, idReleve: { in: ids } }, select: { idReleve: true } });
  return new Set(l.map((x) => x.idReleve));
}

async function sejourDuSoignant(user: JwtPayload, idSejour: string) {
  const acces = await soignantDe(user);
  const s = await prisma.sejour.findFirst({
    where: { id: idSejour, idStructure: acces.idStructure, ...dansLePerimetre(acces) },
    select: { id: true, statut: true, idStructure: true },
  });
  if (!s) throw new NotFoundError('Hospitalisation introuvable');
  return s;
}

export async function relevesDuSejour(user: JwtPayload, idSejour: string, maintenant = new Date()): Promise<RelevesSejourView> {
  const s = await sejourDuSoignant(user, idSejour);
  const garde = gardeA(maintenant, await heuresDe(s.idStructure));
  const releves = await prisma.releveSoins.findMany({
    where: { idSejour: s.id }, orderBy: { debutEquipe: 'desc' }, take: HISTORIQUE, select: SELECTION_RELEVE,
  });
  const [nom, lues] = await Promise.all([nomsDe(releves.map((r) => r.idAuteur)), luesPar(user.userId, releves.map((r) => r.id))]);
  return {
    garde: vueGarde(garde),
    aEcrire: (STATUTS_RELEVE as readonly string[]).includes(s.statut) && !releves.some((r) => r.debutEquipe.getTime() === garde.debut.getTime()),
    releves: releves.map((r) => vueReleve(r, nom, lues)),
  };
}

export async function ecrireReleve(user: JwtPayload, idSejour: string, dto: EcrireReleveDto): Promise<RelevesSejourView> {
  const s = await sejourDuSoignant(user, idSejour);
  if (!(STATUTS_RELEVE as readonly string[]).includes(s.statut)) throw new ConflictError('Ce patient n est plus hospitalise');
  const texte = dto.texte.trim();
  if (texte.length < 3) throw new ValidationError('La releve est vide');
  const maintenant = new Date();
  const garde = gardeA(maintenant, await heuresDe(s.idStructure));
  try {
    await prisma.releveSoins.create({
      data: { idSejour: s.id, equipe: garde.equipe, debutEquipe: garde.debut, texte, idAuteur: user.userId },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new ConflictError('La releve de cette garde est deja ecrite pour ce patient');
    }
    throw e;
  }
  return relevesDuSejour(user, idSejour, maintenant);
}

/** « Pris connaissance » : une fois par soignant ; recliquer ne change rien. */
export async function prendreConnaissance(user: JwtPayload, idReleve: string): Promise<{ lu: true }> {
  const acces = await soignantDe(user);
  const r = await prisma.releveSoins.findFirst({
    where: { id: idReleve, sejour: { idStructure: acces.idStructure, ...dansLePerimetre(acces) } },
    select: { id: true },
  });
  if (!r) throw new NotFoundError('Releve introuvable');
  await prisma.lectureReleve.createMany({ data: [{ idReleve: r.id, idUtilisateur: user.userId }], skipDuplicates: true });
  return { lu: true };
}

// ── Ce que lit l'equipe qui arrive ──────────────────────────────────────

export async function releveEquipe(user: JwtPayload, maintenant = new Date()): Promise<ReleveEquipeView[]> {
  const acces = await soignantDe(user);
  const h = await heuresDe(acces.idStructure);
  const prec = gardePrecedente(gardeA(maintenant, h), h);
  const sejours = await prisma.sejour.findMany({
    where: { idStructure: acces.idStructure, statut: { in: ['EN_COURS', 'SORTIE_DECIDEE'] }, ...dansLePerimetre(acces) },
    select: {
      id: true,
      patient: { select: { utilisateur: { select: { prenom: true, nom: true } } } },
      mouvements: { where: { fin: null }, select: { codeLit: true, lit: { select: { chambre: { select: { service: { select: { nom: true } } } } } } } },
      releves: { where: { debutEquipe: prec.debut }, select: SELECTION_RELEVE },
      lignesPlan: {
        where: { type: { not: 'CONSIGNE' }, siBesoin: false, debut: { lt: prec.fin }, OR: [{ fin: null }, { fin: { gt: prec.debut } }] },
        select: {
          libelle: true, type: true, heures: true, siBesoin: true, debut: true, fin: true, arreteeLe: true,
          administrations: { where: { prevueLe: { gte: prec.debut, lt: prec.fin } }, select: { prevueLe: true, statut: true, motif: true } },
        },
      },
    },
    take: 300,
  });
  const releves = sejours.flatMap((s) => s.releves);
  const [nom, lues] = await Promise.all([nomsDe(releves.map((r) => r.idAuteur)), luesPar(user.userId, releves.map((r) => r.id))]);
  // Un creneau encore dans l'heure de grace n'est pas « oublie ».
  const limite = new Date(Math.min(prec.fin.getTime(), maintenant.getTime() - HEURE_MS));
  return sejours.map((s) => {
    const nonFaits = s.lignesPlan.flatMap((l) => {
      const notes = new Map(l.administrations.map((a) => [a.prevueLe?.getTime(), a]));
      return creneauxEntre(l, prec.debut, limite).flatMap((t) => {
        const a = notes.get(t.getTime());
        if (a?.statut === 'FAIT') return [];
        return [{ libelle: l.libelle, prevueLe: t.toISOString(), motif: a?.motif ?? null }];
      });
    }).sort((x, y) => x.prevueLe.localeCompare(y.prevueLe));
    const lit = s.mouvements[0];
    const r = s.releves[0];
    return {
      idSejour: s.id,
      patient: { prenom: s.patient.utilisateur.prenom, nom: s.patient.utilisateur.nom },
      lit: lit?.codeLit ?? null,
      service: lit?.lit.chambre.service?.nom ?? null,
      releve: r ? vueReleve(r, nom, lues) : null,
      nonFaits,
    };
  }).sort((x, y) => {
    // A lire d'abord : une releve pas encore lue, puis des soins pas faits.
    const poids = (v: ReleveEquipeView) => (v.releve && !v.releve.luParMoi ? 2 : 0) + (v.nonFaits.length ? 1 : 0);
    return poids(y) - poids(x) || (x.lit ?? '').localeCompare(y.lit ?? '');
  });
}
