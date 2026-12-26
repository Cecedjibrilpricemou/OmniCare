// services/gardes-pharmacie.service.ts — A2 (2026-12-26) : la pharmacie de garde.
//
// **Chaque pharmacie declare elle-meme ses gardes.** Personne ne les lui
// impose : le titulaire annonce « je suis de garde samedi de 20 h a lundi
// 8 h », et pendant ce temps le public voit l'officine ouverte, meme si ses
// horaires disent ferme. C'est la seule chose que change une garde.
//
// Heure de Conakry, qui est UTC : les heures saisies sont lues en UTC, comme
// le reste des horaires de la plateforme.
import type {
  DeclarerGardeDto,
  GardePharmacieView,
  GardesAdminView,
  MesGardesView,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import type { EtatOuverture } from '../utils/horaires';
import { envoyerAvisStructure } from './email.service';
import { notifierSansBloquer } from './notification.service';
import { estStructureOfficinale } from '../utils/officine.util';
import { logger } from '../config/logger';
import { env } from '../config/env';

const HEURE_MS = 3_600_000;
const JOUR_MS = 24 * HEURE_MS;
/** 72 heures au plus : un long week-end ferie, pas davantage d'un seul tenant. */
export const DUREE_MAX_HEURES = 72;
/** On declare jusqu'a 3 mois a l'avance. */
export const AVANCE_MAX_JOURS = 90;
/** Une garde saisie un peu en retard (commencee a 20 h, saisie a 20 h 30) reste acceptee. */
const RETARD_TOLERE_MS = HEURE_MS;
/** Le rappel part la veille : dans les 24 heures qui precedent le debut. */
const AVANCE_RAPPEL_MS = JOUR_MS;

const AAAA_MM_JJ_HH_MM = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** « 2026-12-27T20:00 », lu a l'heure de Conakry (UTC). */
export function lireDateHeure(valeur: string, champ: string): Date {
  const m = AAAA_MM_JJ_HH_MM.exec(valeur.trim());
  if (!m) throw new ValidationError(`${champ} : date et heure illisibles`);
  const [an, mois, jour, heure, minute] = m.slice(1).map(Number) as [number, number, number, number, number];
  const d = new Date(Date.UTC(an, mois - 1, jour, heure, minute));
  // 2026-02-31 deviendrait le 3 mars : on refuse plutot que de deviner.
  if (d.getUTCMonth() !== mois - 1 || d.getUTCDate() !== jour || heure > 23 || minute > 59) {
    throw new ValidationError(`${champ} : date et heure illisibles`);
  }
  return d;
}

/** « 08:00 » a l'heure de Conakry. */
function heureDe(d: Date): string {
  return d.toISOString().slice(11, 16);
}

/** Combien de jours separent la fin de la garde d'aujourd'hui (0 : ce soir ou ce matin). */
function dansJours(fin: Date, maintenant: Date): number {
  return Math.round((Math.floor(fin.getTime() / JOUR_MS) * JOUR_MS - Math.floor(maintenant.getTime() / JOUR_MS) * JOUR_MS) / JOUR_MS);
}

// ── L'etat d'ouverture, garde comprise ────────────────────────────────

/** Les gardes en cours des officines donnees : leur fin, par officine. Une seule requete. */
export async function gardesEnCours(ids: string[], maintenant: Date = new Date()): Promise<Map<string, Date>> {
  const fins = new Map<string, Date>();
  if (ids.length === 0) return fins;
  const gardes = await prisma.gardePharmacie.findMany({
    where: { idStructure: { in: [...new Set(ids)] }, debut: { lte: maintenant }, fin: { gt: maintenant } },
    select: { idStructure: true, fin: true },
  });
  for (const g of gardes) {
    const deja = fins.get(g.idStructure);
    if (!deja || g.fin > deja) fins.set(g.idStructure, g.fin);
  }
  return fins;
}

/**
 * L'etat d'une officine quand elle est de garde : ouverte jusqu'a la fin de la
 * garde, quoi que disent ses horaires. Sans garde, l'etat ne change pas.
 */
export function avecGarde(etat: EtatOuverture, finGarde: Date | undefined, maintenant: Date = new Date()): EtatOuverture {
  if (!finGarde || finGarde <= maintenant) return etat;
  const garde = { fin: finGarde.toISOString(), dansJours: dansJours(finGarde, maintenant) };
  // Ouverte 24 h/24 de toute facon : la garde n'ajoute que l'etiquette.
  if (etat.ouvert && etat.permanent) return { ...etat, garde };
  return { ouvert: true, fermeA: heureDe(finGarde), permanent: false, prochaine: null, garde };
}

// ── L'ecran « Mes gardes » de la pharmacie ────────────────────────────

const SELECTION_GARDE = {
  id: true, debut: true, fin: true, finPrevue: true, motifFinAnticipee: true, creeLe: true,
  declarePar: { select: { prenom: true, nom: true } },
} as const;

type LigneGarde = {
  id: string; debut: Date; fin: Date; finPrevue: Date | null; motifFinAnticipee: string | null; creeLe: Date;
  declarePar: { prenom: string; nom: string };
};

function vue(g: LigneGarde, maintenant: Date): GardePharmacieView {
  const statut = g.fin <= maintenant ? 'PASSEE' : g.debut <= maintenant ? 'EN_COURS' : 'A_VENIR';
  return {
    id: g.id,
    debut: g.debut.toISOString(),
    fin: g.fin.toISOString(),
    statut,
    finieAvantLHeure: g.finPrevue !== null,
    finPrevue: g.finPrevue ? g.finPrevue.toISOString() : null,
    motifFinAnticipee: g.motifFinAnticipee,
    declareePar: `${g.declarePar.prenom} ${g.declarePar.nom}`.trim(),
  };
}

/** L'officine de l'utilisateur, et s'il en est le titulaire. */
async function officineDe(user: JwtPayload): Promise<{ idStructure: string; titulaire: boolean; nom: string }> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: user.userId },
    select: {
      idStructure: true,
      structure: { select: { type: true, nom: true } },
      pharmacienProfile: { select: { roleOfficine: true } },
    },
  });
  if (!u?.idStructure || !u.structure || !estStructureOfficinale(u.structure.type)) {
    throw new ForbiddenError('Reserve au personnel d une pharmacie');
  }
  return { idStructure: u.idStructure, titulaire: u.pharmacienProfile?.roleOfficine === 'TITULAIRE', nom: u.structure.nom };
}

async function officineDuTitulaire(user: JwtPayload): Promise<{ idStructure: string; nom: string }> {
  const o = await officineDe(user);
  // Annoncer au public qu'on est ouvert engage l'officine : comme les horaires.
  if (!o.titulaire) throw new ForbiddenError('Seul le titulaire declare les gardes de son officine');
  return o;
}

/** Les gardes de l'officine : celles a venir ou en cours, puis les 20 dernieres passees. */
export async function mesGardes(user: JwtPayload, maintenant: Date = new Date()): Promise<MesGardesView> {
  const { idStructure, titulaire } = await officineDe(user);
  const [aVenir, passees] = await Promise.all([
    prisma.gardePharmacie.findMany({ where: { idStructure, fin: { gt: maintenant } }, select: SELECTION_GARDE, orderBy: { debut: 'asc' } }),
    prisma.gardePharmacie.findMany({ where: { idStructure, fin: { lte: maintenant } }, select: SELECTION_GARDE, orderBy: { debut: 'desc' }, take: 20 }),
  ]);
  return {
    peutDeclarer: titulaire,
    dureeMaxHeures: DUREE_MAX_HEURES,
    avanceMaxJours: AVANCE_MAX_JOURS,
    aVenir: aVenir.map((g) => vue(g, maintenant)),
    passees: passees.map((g) => vue(g, maintenant)),
  };
}

/** Les bornes d'une garde : lisibles, dans l'ordre, 72 heures au plus, ni trop tot ni trop tard. */
function bornes(dto: DeclarerGardeDto, maintenant: Date): { debut: Date; fin: Date } {
  const debut = lireDateHeure(dto.debut, 'Debut');
  const fin = lireDateHeure(dto.fin, 'Fin');
  if (fin <= debut) throw new ValidationError('La fin de la garde doit venir apres son debut');
  if (fin.getTime() - debut.getTime() > DUREE_MAX_HEURES * HEURE_MS) {
    throw new ValidationError(`Une garde dure ${DUREE_MAX_HEURES} heures au plus`);
  }
  if (debut.getTime() < maintenant.getTime() - RETARD_TOLERE_MS) {
    throw new ValidationError('Cette garde commence dans le passe');
  }
  if (debut.getTime() > maintenant.getTime() + AVANCE_MAX_JOURS * JOUR_MS) {
    throw new ValidationError(`Une garde se declare ${AVANCE_MAX_JOURS} jours a l'avance au plus`);
  }
  return { debut, fin };
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Deux gardes de la meme officine ne se chevauchent pas. Le verrou serialise
 * les declarations d'une meme officine : deux onglets ne passent pas a deux.
 */
async function verifierChevauchement(tx: Tx, idStructure: string, debut: Date, fin: Date, sauf?: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${'garde:' + idStructure}))`;
  const autre = await tx.gardePharmacie.findFirst({
    where: { idStructure, debut: { lt: fin }, fin: { gt: debut }, ...(sauf ? { id: { not: sauf } } : {}) },
    select: { id: true },
  });
  if (autre) throw new ConflictError('Cette garde chevauche une autre garde deja declaree');
}

export async function declarerGarde(user: JwtPayload, dto: DeclarerGardeDto, maintenant: Date = new Date()): Promise<GardePharmacieView> {
  const { idStructure } = await officineDuTitulaire(user);
  const { debut, fin } = bornes(dto, maintenant);
  const g = await prisma.$transaction(async (tx) => {
    await verifierChevauchement(tx, idStructure, debut, fin);
    return tx.gardePharmacie.create({
      data: { idStructure, debut, fin, idDeclarePar: user.userId },
      select: SELECTION_GARDE,
    });
  });
  return vue(g, maintenant);
}

/** La garde de l'officine du titulaire, ou rien : celle d'une autre officine n'existe pas pour lui. */
async function gardeDeMonOfficine(user: JwtPayload, id: string): Promise<{ idStructure: string; garde: { id: string; debut: Date; fin: Date } }> {
  const { idStructure } = await officineDuTitulaire(user);
  const garde = await prisma.gardePharmacie.findFirst({ where: { id, idStructure }, select: { id: true, debut: true, fin: true } });
  if (!garde) throw new NotFoundError('Garde introuvable');
  return { idStructure, garde };
}

/** Avant son debut seulement : une garde commencee a deja ete annoncee au public. */
export async function modifierGarde(user: JwtPayload, id: string, dto: DeclarerGardeDto, maintenant: Date = new Date()): Promise<GardePharmacieView> {
  const { idStructure, garde } = await gardeDeMonOfficine(user, id);
  if (garde.debut <= maintenant) throw new ConflictError('Cette garde a commence : finissez-la plus tot au lieu de la modifier');
  const { debut, fin } = bornes(dto, maintenant);
  const g = await prisma.$transaction(async (tx) => {
    await verifierChevauchement(tx, idStructure, debut, fin, id);
    const pris = await tx.gardePharmacie.updateMany({ where: { id, debut: { gt: maintenant } }, data: { debut, fin } });
    if (pris.count !== 1) throw new ConflictError('Cette garde a commence entre-temps');
    return tx.gardePharmacie.findUniqueOrThrow({ where: { id }, select: SELECTION_GARDE });
  });
  return vue(g, maintenant);
}

/** Avant son debut seulement. Le journal garde la trace de la suppression. */
export async function supprimerGarde(user: JwtPayload, id: string, maintenant: Date = new Date()): Promise<void> {
  const { garde } = await gardeDeMonOfficine(user, id);
  if (garde.debut <= maintenant) throw new ConflictError('Cette garde a commence : finissez-la plus tot au lieu de la supprimer');
  const pris = await prisma.gardePharmacie.deleteMany({ where: { id, debut: { gt: maintenant } } });
  if (pris.count !== 1) throw new ConflictError('Cette garde a commence entre-temps');
}

/** Une garde en cours se finit maintenant, avec un motif. Le public le voit tout de suite. */
export async function finirGarde(user: JwtPayload, id: string, motif: string, maintenant: Date = new Date()): Promise<GardePharmacieView> {
  const { garde } = await gardeDeMonOfficine(user, id);
  if (garde.debut > maintenant) throw new ConflictError("Cette garde n'a pas commence : modifiez-la ou supprimez-la");
  if (garde.fin <= maintenant) throw new ConflictError('Cette garde est deja finie');
  const pris = await prisma.gardePharmacie.updateMany({
    where: { id, fin: { gt: maintenant }, finPrevue: null },
    data: { fin: maintenant, finPrevue: garde.fin, motifFinAnticipee: motif.trim(), idFiniePar: user.userId },
  });
  if (pris.count !== 1) throw new ConflictError('Cette garde est deja finie');
  const g = await prisma.gardePharmacie.findUniqueOrThrow({ where: { id }, select: SELECTION_GARDE });
  return vue(g, maintenant);
}

// ── Le rappel de la veille ─────────────────────────────────────────────

function siteDesEquipes(): string {
  return (env.PRO_URL || env.FRONTEND_URL).replace(/\/+$/, '');
}

/** « samedi 27/12 a 20:00 » */
function quand(d: Date): string {
  const jours = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const jj = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${jours[d.getUTCDay()]} ${jj}/${mm} à ${heureDe(d)}`;
}

/**
 * La veille d'une garde, le titulaire recoit une notification et un e-mail :
 * le temps de corriger une erreur avant que le public ne se deplace. Une fois
 * par garde (la ligne est prise avant l'envoi). Une garde declaree moins de
 * 24 heures avant son debut n'a pas de rappel : elle vient d'etre saisie.
 */
export async function envoyerRappelsGarde(maintenant: Date = new Date()): Promise<{ examinees: number; envoyes: number }> {
  const gardes = await prisma.gardePharmacie.findMany({
    where: { rappelEnvoyeLe: null, debut: { gt: maintenant, lte: new Date(maintenant.getTime() + AVANCE_RAPPEL_MS) } },
    select: { id: true, debut: true, fin: true, creeLe: true, idStructure: true, structure: { select: { nom: true } } },
    take: 500,
  });
  let envoyes = 0;
  for (const g of gardes) {
    const pris = await prisma.gardePharmacie.updateMany({ where: { id: g.id, rappelEnvoyeLe: null }, data: { rappelEnvoyeLe: maintenant } });
    if (pris.count !== 1) continue;
    if (g.debut.getTime() - g.creeLe.getTime() < AVANCE_RAPPEL_MS) continue;
    const titulaires = await prisma.utilisateur.findMany({
      where: { idStructure: g.idStructure, estActif: true, supprimeLe: null, pharmacienProfile: { is: { roleOfficine: 'TITULAIRE' } } },
      select: { id: true, email: true },
    });
    const texte = `Votre garde commence ${quand(g.debut)} et finit ${quand(g.fin)}. Si ce n'est pas juste, corrigez-la dans « Mes gardes » avant qu'elle ne commence.`;
    for (const t of titulaires) {
      await notifierSansBloquer({
        idUtilisateur: t.id,
        type: 'RAPPEL_GARDE',
        titre: 'Votre garde commence demain',
        contenu: texte,
        lienAction: '/pharmacien/gardes',
        metadonnees: { idGarde: g.id },
      });
      if (t.email) {
        try {
          await envoyerAvisStructure({
            destinataire: t.email,
            nomStructure: g.structure.nom,
            sujet: 'Votre garde commence demain',
            titre: 'Votre garde commence demain',
            lignes: [`Début : ${quand(g.debut)}.`, `Fin : ${quand(g.fin)}.`, "Si ce n'est pas juste, corrigez-la avant qu'elle ne commence."],
            lien: `${siteDesEquipes()}/pharmacien/gardes`,
            libelleLien: 'Voir mes gardes',
            mention: "Vous recevez ce rappel parce que vous êtes titulaire de cette pharmacie et qu'une garde y est déclarée.",
          });
        } catch (e) {
          logger.warn('[GARDES] rappel par e-mail non envoye', { idGarde: g.id, erreur: (e as Error).message });
        }
      }
      envoyes += 1;
    }
  }
  return { examinees: gardes.length, envoyes };
}

// ── La page de l'administration nationale ─────────────────────────────

/**
 * Les gardes de ce soir et des 7 jours suivants, par jour et par prefecture,
 * en lecture seule. Une prefecture qui a des pharmacies et aucune garde un
 * soir est signalee : c'est la nuit ou un malade ne trouve rien d'ouvert.
 */
export async function gardesPourLAdmin(maintenant: Date = new Date()): Promise<GardesAdminView> {
  const minuit = Math.floor(maintenant.getTime() / JOUR_MS) * JOUR_MS;
  const fenetreFin = new Date(minuit + 8 * JOUR_MS);
  const [gardes, officines] = await Promise.all([
    prisma.gardePharmacie.findMany({
      where: { fin: { gt: maintenant }, debut: { lt: fenetreFin }, structure: { estActive: true, supprimeeLe: null } },
      select: {
        id: true, debut: true, fin: true,
        structure: { select: { id: true, nom: true, prefecture: true, commune: true, telephone: true } },
      },
      orderBy: { debut: 'asc' },
      take: 2000,
    }),
    prisma.structureSante.groupBy({
      by: ['prefecture'],
      where: { type: 'PHARMACIE', estActive: true, supprimeeLe: null },
      _count: { _all: true },
    }),
  ]);
  const prefectures = officines.map((o) => o.prefecture).filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr'));
  const jours: GardesAdminView['jours'] = [];
  for (let i = 0; i < 8; i += 1) {
    // Le soir de ce jour : 22 h, l'heure ou il faut trouver une pharmacie ouverte.
    const soir = new Date(minuit + i * JOUR_MS + 22 * HEURE_MS);
    const ceSoir = gardes.filter((g) => g.debut <= soir && g.fin > soir);
    jours.push({
      date: new Date(minuit + i * JOUR_MS).toISOString().slice(0, 10),
      gardes: ceSoir.map((g) => ({
        id: g.id,
        debut: g.debut.toISOString(),
        fin: g.fin.toISOString(),
        idPharmacie: g.structure.id,
        pharmacie: g.structure.nom,
        prefecture: g.structure.prefecture,
        commune: g.structure.commune,
        telephone: g.structure.telephone,
      })),
      prefecturesSansGarde: prefectures.filter((p) => !ceSoir.some((g) => g.structure.prefecture === p)),
    });
  }
  return { jours };
}
