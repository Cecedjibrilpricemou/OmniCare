// La messagerie interne d'une structure (2026-12-05).
//
// **Qui s'ecrit.** Les membres d'une meme structure, et ceux d'une structure
// et de sa pharmacie rattachee (parent <-> enfant). Jamais un patient, un
// livreur, ni l'administration de la plateforme. Medecins et sages-femmes y sont
// depuis le lot 2, avec leurs anciens messages (migration
// 20261211090000_messagerie_medecins).
//
// **Deux sortes de conversations.**
//   - A deux : une seule par paire (cle « D:<idA>:<idB> »). On y ecrit tant
//     que l'autre est actif et reste dans la meme famille de structures ; on
//     relit toujours ce qui a ete echange.
//   - Le fil « Toute l'equipe » d'une structure (cle « E:<idStructure> ») :
//     tout membre le lit ; le responsable y publie, et ceux a qui il l'a
//     delegue (MESSAGERIE_PUBLIER).
//
// **Ce que personne d'autre ne lit.** Une conversation a deux ne s'ouvre qu'a
// ses deux participants : l'administrateur ne lit pas celles de son equipe.
//
// **Le texte est chiffre au repos** (`MessageInterne.contenu`), masque dans le
// journal d'audit, et absent des notifications : la cloche dit qui a ecrit,
// jamais ce qu'il a ecrit.
//
// **Lot 5 (2026-12-05), a la maniere de WhatsApp.**
//   - Les coches : chaque participant porte `recuJusquA` (il avait la
//     plateforme ouverte) et `luJusquA`. L'ecran en deduit la coche simple,
//     double grise ou double bleue ; dans le fil d'equipe, bleue quand tous
//     ont lu. Seul qui publie dans le fil voit qui l'a lu.
//   - « En ligne » a deux, d'apres les sockets ouvertes. Jamais « vu a » :
//     entre collegues, ce serait surveiller les heures de chacun.
//   - Supprimer : son propre message pendant une heure ; dans le fil d'equipe,
//     le responsable supprime n'importe lequel. Le texte est efface, le journal
//     d'audit ne garde que qui et quand.
//   - Les mentions @ dans le fil d'equipe : seuls les membres de la structure.
//   - « X ecrit... » : un evenement sans texte, jamais garde.
import type {
  CollegueView,
  ConversationView,
  EcritureEvent,
  EtatConversationEvent,
  MessageInterneEvent,
  FichierMessageView,
  AppelMessageView,
  MessageInterneView,
  MessageSupprimeEvent,
  PresenceEvent,
  RepereLectureView,
  Role as RoleVue,
} from '@baobaoheath/shared-types';
import {
  DELAI_SUPPRESSION_MESSAGE_MS, DUREE_MAX_VOCAL, MESSAGE_INTERNE_LONGUEUR_MAX, PERMISSIONS_METIER, TAILLE_MAX_VOCAL,
} from '@baobaoheath/shared-types';
import { GenreFichier, Role, TypeConversation } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { emitToUser, estConnecte } from '../realtime/socket.server';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estResponsable, membre, structureDuMembre } from './apparence.service';
import { notifierSansBloquer } from './notification.service';
import { aLaPermission } from './metiers.service';
import {
  TAILLE_MAX_FICHIER_MESSAGE, effacerFichier, ecrireFichier, fichiersActives, lireFichierDisque,
  nomSur, preparerImage, reconnaitreFichier,
} from './fichier-message.service';
import { randomBytes } from 'crypto';

/** Les roles qui ont la messagerie. */
export const ROLES_MESSAGERIE: readonly Role[] = [
  Role.ADMIN_STRUCTURE, Role.AGENT_ACCUEIL, Role.CAISSIER, Role.TECHNICIEN_LABO,
  Role.PHARMACIEN, Role.INFIRMIER, Role.ASC, Role.ASC_SUPERVISOR, Role.ASSUREUR,
  // Lot 2 (2026-12-05).
  Role.MEDECIN, Role.SAGE_FEMME,
];

/** Les evenements en direct (lot 5). */
export const EVENEMENTS = {
  message: 'messagerie:message',
  etat: 'messagerie:etat',
  presence: 'messagerie:presence',
  ecrit: 'messagerie:ecrit',
  supprime: 'messagerie:supprime',
} as const;

/** Au plus tant de personnes citees dans une annonce. */
const MENTIONS_MAX = 20;

/** Les metiers a qui l'administrateur peut confier la publication des annonces. */
const DELEGUES_POSSIBLES: readonly string[] =
  PERMISSIONS_METIER.find((p) => p.code === 'MESSAGERIE_PUBLIER')?.delegation ?? [];

/**
 * Publier dans le fil de l'equipe : le responsable, ou un delegue. Verifie
 * ici, et non par `aLaPermission` seule : elle laisse passer un role que la
 * permission ne concerne pas (un technicien de laboratoire, un pharmacien).
 */
async function peutPublier(user: JwtPayload, responsable: boolean): Promise<boolean> {
  if (responsable) return true;
  if (!DELEGUES_POSSIBLES.includes(user.role)) return false;
  return aLaPermission(user.userId, user.role, 'MESSAGERIE_PUBLIER');
}

/** Une page de messages : les plus recents, puis on remonte. */
const PAGE_MESSAGES = 50;

const SELECTION_COLLEGUE = {
  id: true, prenom: true, nom: true, photoUrl: true, role: true, estActif: true, supprimeLe: true,
  idStructure: true,
  medecinProfile: { select: { idStructure: true } },
  pharmacienProfile: { select: { idStructure: true } },
  ascProfile: { select: { idStructure: true } },
} as const;

type LigneCollegue = {
  id: string; prenom: string; nom: string; photoUrl: string | null; role: Role;
  estActif: boolean; supprimeLe: Date | null;
  idStructure: string | null;
  medecinProfile: { idStructure: string | null } | null;
  pharmacienProfile: { idStructure: string | null } | null;
  ascProfile: { idStructure: string | null } | null;
};

function structureDe(u: LigneCollegue): string | null {
  return u.idStructure ?? u.medecinProfile?.idStructure ?? u.pharmacienProfile?.idStructure ?? u.ascProfile?.idStructure ?? null;
}

function estDeLaMessagerie(u: LigneCollegue): boolean {
  return u.estActif && !u.supprimeLe && (ROLES_MESSAGERIE as readonly string[]).includes(u.role);
}

/** Moi : mon compte, ma structure, et si j'en suis le responsable. */
async function moi(user: JwtPayload) {
  if (!(ROLES_MESSAGERIE as readonly string[]).includes(user.role)) {
    throw new ForbiddenError("La messagerie n'est pas ouverte a ce compte.");
  }
  const m = await membre(user.userId);
  const idStructure = structureDuMembre(m);
  if (!idStructure) throw new ForbiddenError("Ce compte n'est rattache a aucune structure.");
  return { id: user.userId, idStructure, responsable: estResponsable(m), publie: await peutPublier(user, estResponsable(m)) };
}

/**
 * La famille d'une structure : elle-meme, son parent, ses enfants. Une
 * clinique ecrit a ses pharmacies ; une pharmacie a sa clinique (pas aux
 * autres pharmacies de la clinique).
 */
export async function familleDe(idStructure: string): Promise<{ ids: string[]; noms: Map<string, string> }> {
  const s = await prisma.structureSante.findUnique({
    where: { id: idStructure },
    select: {
      id: true, nom: true,
      structureParente: { select: { id: true, nom: true } },
      structuresEnfants: { where: { estActive: true, supprimeeLe: null }, select: { id: true, nom: true } },
    },
  });
  if (!s) throw new NotFoundError('Structure introuvable');
  const toutes = [{ id: s.id, nom: s.nom }, ...(s.structureParente ? [s.structureParente] : []), ...s.structuresEnfants];
  return { ids: toutes.map((x) => x.id), noms: new Map(toutes.map((x) => [x.id, x.nom])) };
}

function vueCollegue(u: LigneCollegue, noms: Map<string, string>): CollegueView {
  const s = structureDe(u);
  return {
    id: u.id, prenom: u.prenom, nom: u.nom, photoUrl: u.photoUrl, role: u.role as RoleVue,
    structure: (s && noms.get(s)) ?? '',
  };
}

/** Les membres d'un ensemble de structures, de la messagerie et actifs. */
async function membresDe(idsStructures: string[], sauf?: string): Promise<LigneCollegue[]> {
  const dans = { in: idsStructures };
  const lignes = await prisma.utilisateur.findMany({
    where: {
      ...(sauf ? { id: { not: sauf } } : {}),
      role: { in: [...ROLES_MESSAGERIE] },
      estActif: true,
      supprimeLe: null,
      OR: [
        { idStructure: dans },
        { medecinProfile: { idStructure: dans } },
        { pharmacienProfile: { idStructure: dans } },
        { ascProfile: { idStructure: dans } },
      ],
    },
    select: SELECTION_COLLEGUE,
    orderBy: [{ prenom: 'asc' }, { nom: 'asc' }],
  });
  return lignes as LigneCollegue[];
}

/** L'annuaire : a qui je peux ecrire. */
export async function collegues(user: JwtPayload, recherche?: string): Promise<CollegueView[]> {
  const me = await moi(user);
  const { ids, noms } = await familleDe(me.idStructure);
  const q = (recherche ?? '').trim().toLowerCase();
  return (await membresDe(ids, me.id))
    .filter((u) => !q || `${u.prenom} ${u.nom}`.toLowerCase().includes(q))
    .map((u) => vueCollegue(u, noms));
}

const cleDirecte = (a: string, b: string) => `D:${[a, b].sort().join(':')}`;
const cleEquipe = (idStructure: string) => `E:${idStructure}`;

/** Le fil d'equipe de ma structure, cree a la premiere visite. */
async function filEquipe(idStructure: string, idUtilisateur: string) {
  const conv = await prisma.conversation.upsert({
    where: { cle: cleEquipe(idStructure) },
    create: { type: TypeConversation.EQUIPE, cle: cleEquipe(idStructure), idStructure },
    update: {},
    select: { id: true },
  });
  // Un nouveau venu ne trouve pas tout l'historique en non lu.
  const maintenant = new Date();
  await prisma.participantConversation.upsert({
    where: { idConversation_idUtilisateur: { idConversation: conv.id, idUtilisateur } },
    create: { idConversation: conv.id, idUtilisateur, luJusquA: maintenant, recuJusquA: maintenant },
    update: {},
  });
  return conv.id;
}

/** Ouvrir (ou retrouver) la conversation a deux avec un collegue. */
export async function ouvrirConversation(user: JwtPayload, idCollegue: string): Promise<ConversationView> {
  const me = await moi(user);
  if (idCollegue === me.id) throw new ValidationError('On ne s’ecrit pas a soi-meme.');
  const { ids } = await familleDe(me.idStructure);
  const autre = (await prisma.utilisateur.findUnique({ where: { id: idCollegue }, select: SELECTION_COLLEGUE })) as LigneCollegue | null;
  const s = autre ? structureDe(autre) : null;
  if (!autre || !estDeLaMessagerie(autre) || !s || !ids.includes(s)) {
    // Meme reponse pour un inconnu et pour un compte hors de l'equipe.
    throw new NotFoundError('Collegue introuvable');
  }
  const cle = cleDirecte(me.id, autre.id);
  const conv = await prisma.conversation.upsert({
    where: { cle },
    create: {
      type: TypeConversation.DIRECTE, cle, idStructure: me.idStructure,
      participants: { create: [{ idUtilisateur: me.id, luJusquA: new Date() }, { idUtilisateur: autre.id }] },
    },
    update: {},
    select: { id: true },
  });
  const vue = (await mesConversations(user)).find((c) => c.id === conv.id);
  if (!vue) throw new NotFoundError('Conversation introuvable');
  return vue;
}

/** Mes conversations : le fil d'equipe d'abord, puis les plus recentes. */
export async function mesConversations(user: JwtPayload): Promise<ConversationView[]> {
  const me = await moi(user);
  const idEquipe = await filEquipe(me.idStructure, me.id);
  const { ids: famille, noms } = await familleDe(me.idStructure);

  const participations = await prisma.participantConversation.findMany({
    where: {
      idUtilisateur: me.id,
      // Le fil d'une ancienne structure ne suit pas un agent mute.
      OR: [{ conversation: { type: TypeConversation.DIRECTE } }, { idConversation: idEquipe }],
    },
    select: {
      luJusquA: true,
      conversation: {
        select: {
          id: true, type: true, idStructure: true, dernierMessageLe: true,
          structure: { select: { nom: true } },
          participants: { where: { idUtilisateur: { not: me.id } }, select: { utilisateur: { select: SELECTION_COLLEGUE } } },
          messages: { orderBy: { envoyeLe: 'desc' }, take: 1, select: { contenu: true, envoyeLe: true, idExpediteur: true, supprimeLe: true, fichier: { select: { genre: true } }, appel: { select: { video: true, issue: true, duree: true } } } },
        },
      },
    },
  });

  const vues = await Promise.all(participations.map(async (p): Promise<ConversationView> => {
    const c = p.conversation;
    // Le fil d'equipe n'a pas d'« autre » : ses lignes ne sont que des marque-pages.
    const autreLigne = c.type === TypeConversation.DIRECTE
      ? ((c.participants[0]?.utilisateur ?? null) as LigneCollegue | null)
      : null;
    const nonLus = await prisma.messageInterne.count({
      where: {
        idConversation: c.id,
        idExpediteur: { not: me.id },
        supprimeLe: null,
        ...(p.luJusquA ? { envoyeLe: { gt: p.luJusquA } } : {}),
      },
    });
    const dernier = c.messages[0];
    const sAutre = autreLigne ? structureDe(autreLigne) : null;
    const peutEcrire = c.type === TypeConversation.EQUIPE
      ? me.publie
      : !!autreLigne && estDeLaMessagerie(autreLigne) && !!sAutre && famille.includes(sAutre);
    return {
      id: c.id,
      type: c.type,
      autre: autreLigne ? vueCollegue(autreLigne, noms) : null,
      nomStructure: c.structure.nom,
      dernierMessage: dernier
        ? {
          contenu: dernier.supprimeLe ? '' : dernier.contenu, envoyeLe: dernier.envoyeLe, deMoi: dernier.idExpediteur === me.id,
          supprime: !!dernier.supprimeLe, fichier: dernier.supprimeLe ? null : dernier.fichier?.genre ?? null,
          appel: dernier.supprimeLe ? null : dernier.appel ?? null,
        }
        : null,
      dernierMessageLe: c.dernierMessageLe,
      nonLus,
      peutEcrire,
      enLigne: autreLigne ? await estConnecte(autreLigne.id) : false,
      jeModere: c.type === TypeConversation.EQUIPE && me.responsable,
    };
  }));

  return vues.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'EQUIPE' ? -1 : 1;
    return new Date(b.dernierMessageLe).getTime() - new Date(a.dernierMessageLe).getTime();
  });
}

/**
 * Une conversation que je peux lire : j'en suis participant (a deux), ou
 * membre de sa structure (fil d'equipe).
 */
async function conversationLisible(idConversation: string, me: { id: string; idStructure: string }) {
  const c = await prisma.conversation.findUnique({
    where: { id: idConversation },
    select: { id: true, type: true, idStructure: true, participants: { select: { idUtilisateur: true } } },
  });
  const lisible = !!c && (c.type === TypeConversation.EQUIPE
    ? c.idStructure === me.idStructure
    : c.participants.some((p) => p.idUtilisateur === me.id));
  // Meme reponse qu'une conversation inexistante : rien ne se devine.
  if (!c || !lisible) throw new NotFoundError('Conversation introuvable');
  return c;
}

type ConversationLisible = Awaited<ReturnType<typeof conversationLisible>>;

const SELECTION_MESSAGE = {
  id: true, idConversation: true, contenu: true, envoyeLe: true, mentions: true, supprimeLe: true,
  expediteur: { select: { id: true, prenom: true, nom: true, photoUrl: true, role: true } },
  // Lot M6a : le fichier joint, sans son contenu (il se lit par sa route gardee).
  fichier: { select: { id: true, nom: true, type: true, genre: true, taille: true, duree: true } },
  // Lot M7 : la trace d'un appel.
  appel: { select: { video: true, issue: true, duree: true } },
} as const;

type LigneMessage = {
  id: string; idConversation: string; contenu: string; envoyeLe: Date; mentions: string[]; supprimeLe: Date | null;
  expediteur: { id: string; prenom: string; nom: string; photoUrl: string | null; role: Role };
  fichier?: FichierMessageView | null;
  appel?: AppelMessageView | null;
};

type Noms = Map<string, { prenom: string; nom: string }>;

/** Les noms des personnes citees, en une lecture. */
async function nomsDesMentions(lignes: LigneMessage[]): Promise<Noms> {
  const ids = [...new Set(lignes.flatMap((m) => m.mentions))];
  if (ids.length === 0) return new Map();
  const gens = await prisma.utilisateur.findMany({ where: { id: { in: ids } }, select: { id: true, prenom: true, nom: true } });
  return new Map(gens.map((g) => [g.id, { prenom: g.prenom, nom: g.nom }]));
}

function vueMessage(m: LigneMessage, idMoi: string, noms: Noms): MessageInterneView {
  const supprime = !!m.supprimeLe;
  return {
    id: m.id,
    idConversation: m.idConversation,
    // Supprime : le texte est deja efface en base ; on ne renvoie rien.
    contenu: supprime ? '' : m.contenu,
    envoyeLe: m.envoyeLe,
    expediteur: { ...m.expediteur, role: m.expediteur.role as RoleVue },
    deMoi: m.expediteur.id === idMoi,
    supprime,
    mentions: supprime ? [] : m.mentions.flatMap((id) => {
      const n = noms.get(id);
      return n ? [{ id, prenom: n.prenom, nom: n.nom }] : [];
    }),
    fichier: supprime ? null : m.fichier ?? null,
    appel: supprime ? null : m.appel ?? null,
  };
}

/** Les messages d'une conversation, du plus ancien au plus recent ; `avant` pour remonter. */
export async function messages(user: JwtPayload, idConversation: string, avant?: Date): Promise<MessageInterneView[]> {
  const me = await moi(user);
  await conversationLisible(idConversation, me);
  const lignes = (await prisma.messageInterne.findMany({
    where: { idConversation, ...(avant ? { envoyeLe: { lt: avant } } : {}) },
    orderBy: { envoyeLe: 'desc' },
    take: PAGE_MESSAGES,
    select: SELECTION_MESSAGE,
  })) as LigneMessage[];
  const noms = await nomsDesMentions(lignes);
  return lignes.reverse().map((m) => vueMessage(m, me.id, noms));
}

/** Ceux qui suivent la lecture d'une conversation : l'autre (a deux), ceux qui y ont publie (equipe). */
async function interessesParLaLecture(c: ConversationLisible, idLecteur: string): Promise<string[]> {
  if (c.type === TypeConversation.DIRECTE) return c.participants.map((p) => p.idUtilisateur).filter((id) => id !== idLecteur);
  const auteurs = await prisma.messageInterne.findMany({
    where: { idConversation: c.id, idExpediteur: { not: idLecteur } },
    distinct: ['idExpediteur'],
    select: { idExpediteur: true },
  });
  return auteurs.map((a) => a.idExpediteur);
}

/** Tout est lu jusqu'a maintenant. Ceux qui attendent les coches bleues le savent tout de suite. */
export async function marquerLu(user: JwtPayload, idConversation: string): Promise<void> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  const maintenant = new Date();
  await prisma.participantConversation.upsert({
    where: { idConversation_idUtilisateur: { idConversation, idUtilisateur: me.id } },
    create: { idConversation, idUtilisateur: me.id, luJusquA: maintenant, recuJusquA: maintenant },
    update: { luJusquA: maintenant, recuJusquA: maintenant },
  });
  const evenement: EtatConversationEvent = { idConversation, idUtilisateur: me.id, recuJusquA: maintenant, luJusquA: maintenant };
  for (const id of await interessesParLaLecture(c, me.id)) emitToUser(id, EVENEMENTS.etat, evenement);
}

/**
 * Jusqu'ou chacun a recu et lu : de quoi dessiner les coches. A deux :
 * l'autre. Fil d'equipe : tous les membres, mais pour qui y publie
 * seulement ; les autres n'ont pas a savoir qui lit quoi.
 */
export async function reperes(user: JwtPayload, idConversation: string): Promise<RepereLectureView[]> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  const lignes = await prisma.participantConversation.findMany({
    where: { idConversation, idUtilisateur: { not: me.id } },
    select: { idUtilisateur: true, recuJusquA: true, luJusquA: true, utilisateur: { select: { prenom: true, nom: true, photoUrl: true, role: true } } },
  });
  if (c.type === TypeConversation.DIRECTE) {
    return lignes.map((l) => ({
      id: l.idUtilisateur, prenom: l.utilisateur.prenom, nom: l.utilisateur.nom, photoUrl: l.utilisateur.photoUrl,
      role: l.utilisateur.role as RoleVue, recuJusquA: l.recuJusquA, luJusquA: l.luJusquA,
    }));
  }
  if (!me.publie) return [];
  const parId = new Map(lignes.map((l) => [l.idUtilisateur, l]));
  return (await membresDe([c.idStructure], me.id)).map((u) => ({
    id: u.id, prenom: u.prenom, nom: u.nom, photoUrl: u.photoUrl, role: u.role as RoleVue,
    recuJusquA: parId.get(u.id)?.recuJusquA ?? null,
    luJusquA: parId.get(u.id)?.luJusquA ?? null,
  }));
}

/** Le nombre de messages non lus, toutes conversations confondues (le menu). */
export async function totalNonLus(user: JwtPayload): Promise<number> {
  return (await mesConversations(user)).reduce((n, c) => n + c.nonLus, 0);
}

/** La page de la messagerie, selon l'espace du destinataire. */
export function lienMessagerie(role: Role, typeStructure: string | null, idConversation: string): string | undefined {
  const espaces: Partial<Record<Role, string>> = {
    [Role.ADMIN_STRUCTURE]: typeStructure === 'LABORATOIRE' ? '/laboratoire' : '/hopital',
    [Role.AGENT_ACCUEIL]: '/hopital',
    [Role.CAISSIER]: '/hopital',
    [Role.TECHNICIEN_LABO]: '/laboratoire',
    [Role.PHARMACIEN]: '/pharmacien',
    [Role.INFIRMIER]: '/infirmier',
    [Role.ASC]: '/asc',
    [Role.ASC_SUPERVISOR]: '/asc',
    [Role.ASSUREUR]: '/assureur',
    [Role.MEDECIN]: '/medecin',
    [Role.SAGE_FEMME]: '/medecin',
  };
  const racine = espaces[role];
  return racine ? `${racine}/messagerie?c=${encodeURIComponent(idConversation)}` : undefined;
}

/**
 * Qui recoit un message, et qui y est cite : les regles d'ecriture, les memes
 * pour un texte et pour un fichier. `mentions` : dans le fil d'equipe, les
 * membres cites par @ ; un id hors de la structure est ignore.
 */
async function destinatairesDe(
  me: Awaited<ReturnType<typeof moi>>, c: ConversationLisible, mentions: string[],
): Promise<{ destinataires: string[]; cites: string[] }> {
  if (c.type === TypeConversation.EQUIPE) {
    if (!me.publie) throw new ForbiddenError("Seuls le responsable de la structure et ses delegues publient dans le fil de l'equipe.");
    const destinataires = (await membresDe([c.idStructure], me.id)).map((u) => u.id);
    return { destinataires, cites: [...new Set(mentions)].filter((id) => destinataires.includes(id)).slice(0, MENTIONS_MAX) };
  }
  const idAutre = c.participants.find((p) => p.idUtilisateur !== me.id)?.idUtilisateur;
  const autre = idAutre
    ? ((await prisma.utilisateur.findUnique({ where: { id: idAutre }, select: SELECTION_COLLEGUE })) as LigneCollegue | null)
    : null;
  const { ids } = await familleDe(me.idStructure);
  const s = autre ? structureDe(autre) : null;
  if (!autre || !estDeLaMessagerie(autre) || !s || !ids.includes(s)) {
    throw new ForbiddenError("Ce collegue ne fait plus partie de votre equipe : la conversation reste lisible, mais on n'y ecrit plus.");
  }
  return { destinataires: [autre.id], cites: [] };
}

/**
 * Un message vient d'etre ecrit : son auteur l'a lu, il part en direct aux
 * destinataires, et la cloche les previent - jamais avec le texte, ni le nom
 * d'un fichier : la table des notifications n'est pas chiffree.
 */
async function diffuser(
  me: Awaited<ReturnType<typeof moi>>, c: ConversationLisible, m: LigneMessage, destinataires: string[],
  options: { avis?: { titre: string; contenu: string } | null; luParTous?: boolean } = {},
): Promise<MessageInterneView> {
  const idConversation = c.id;
  await prisma.conversation.update({ where: { id: idConversation }, data: { dernierMessageLe: m.envoyeLe } });
  // Ce que j'envoie, je l'ai lu.
  await prisma.participantConversation.upsert({
    where: { idConversation_idUtilisateur: { idConversation, idUtilisateur: me.id } },
    create: { idConversation, idUtilisateur: me.id, luJusquA: m.envoyeLe, recuJusquA: m.envoyeLe },
    update: { luJusquA: m.envoyeLe, recuJusquA: m.envoyeLe },
  });

  const noms = await nomsDesMentions(m.mentions.length ? [m] : []);
  const lignes = await prisma.utilisateur.findMany({
    where: { id: { in: destinataires } },
    select: { id: true, role: true, structure: { select: { type: true } } },
  });
  const auteur = `${m.expediteur.prenom} ${m.expediteur.nom}`;
  for (const d of lignes) {
    const lien = lienMessagerie(d.role, d.structure?.type ?? null, idConversation) ?? null;
    const mentionne = m.mentions.includes(d.id);
    const evenement: MessageInterneEvent = { ...vueMessage(m, d.id, noms), lien, mentionne };
    emitToUser(d.id, EVENEMENTS.message, evenement);
    if (options.luParTous) {
      // Lot M7 : un appel decroche, l'autre l'a vecu : rien de non lu.
      await prisma.participantConversation.upsert({
        where: { idConversation_idUtilisateur: { idConversation, idUtilisateur: d.id } },
        create: { idConversation, idUtilisateur: d.id, luJusquA: m.envoyeLe, recuJusquA: m.envoyeLe },
        update: { luJusquA: m.envoyeLe, recuJusquA: m.envoyeLe },
      });
      continue;
    }
    await recuSiConnecte(d.id, idConversation, m.envoyeLe, me.id);
    if (options.avis) {
      await notifierSansBloquer({
        idUtilisateur: d.id, type: 'NOUVEAU_MESSAGE', titre: options.avis.titre, contenu: options.avis.contenu,
        lienAction: lien ?? undefined, metadonnees: { idConversation, idMessage: m.id },
      });
      continue;
    }
    await notifierSansBloquer({
      idUtilisateur: d.id,
      type: 'NOUVEAU_MESSAGE',
      titre: mentionne
        ? `${auteur} vous a mentionne`
        : c.type === TypeConversation.EQUIPE ? `Annonce de ${auteur}` : `Nouveau message de ${auteur}`,
      // Jamais le texte : la table des notifications n'est pas chiffree.
      contenu: mentionne
        ? "Vous etes cite dans une annonce a l'equipe."
        : c.type === TypeConversation.EQUIPE ? "Une annonce a l'equipe vous attend dans la messagerie." : 'Un message vous attend dans la messagerie.',
      lienAction: lien ?? undefined,
      metadonnees: { idConversation, idMessage: m.id },
    });
  }
  return vueMessage(m, me.id, noms);
}

/** Envoyer un message. Le texte part tel quel aux destinataires, jamais dans la cloche. */
export async function envoyer(user: JwtPayload, idConversation: string, contenu: string, mentions: string[] = []): Promise<MessageInterneView> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  const texte = contenu.trim();
  if (!texte) throw new ValidationError('Message vide.');
  const { destinataires, cites } = await destinatairesDe(me, c, mentions);

  const m = (await prisma.messageInterne.create({
    data: { idConversation, idExpediteur: me.id, contenu: texte, mentions: cites },
    select: SELECTION_MESSAGE,
  })) as LigneMessage;
  return diffuser(me, c, m, destinataires);
}

// ── Lot M7 (2026-12-06) : les appels ────────────────────────────────

/** Qui appelle, et qui sonne : de quoi annoncer l'appel. */
export interface PartiesAppel {
  idConversation: string;
  appelant: { id: string; prenom: string; nom: string; photoUrl: string | null };
  idAppele: string;
}

/**
 * Lot M7 : peut-on appeler dans cette conversation ? A deux seulement (le
 * fil d'equipe viendra plus tard), et avec les memes regles que pour ecrire :
 * un collegue parti ne s'appelle plus.
 */
export async function preparerAppel(user: JwtPayload, idConversation: string): Promise<PartiesAppel> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  if (c.type !== TypeConversation.DIRECTE) throw new ForbiddenError("On n'appelle qu'un collegue, pas toute l'equipe.");
  const { destinataires } = await destinatairesDe(me, c, []);
  const idAppele = destinataires[0];
  if (!idAppele) throw new ForbiddenError('Personne a appeler.');
  const appelant = await prisma.utilisateur.findUnique({ where: { id: me.id }, select: { id: true, prenom: true, nom: true, photoUrl: true } });
  if (!appelant) throw new NotFoundError('Compte introuvable');
  return { idConversation, appelant, idAppele };
}

/**
 * Lot M7 : la trace d'un appel dans la conversation, au nom de celui qui a
 * appele. Decroche : rien de non lu, pas de cloche. Manque : la cloche
 * previent l'appele, sans plus.
 */
export async function tracerAppel(user: JwtPayload, idConversation: string, appel: AppelMessageView): Promise<MessageInterneView> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  const { destinataires } = await destinatairesDe(me, c, []);
  const m = (await prisma.messageInterne.create({
    data: {
      idConversation, idExpediteur: me.id, contenu: '', mentions: [],
      appel: { create: { video: appel.video, issue: appel.issue, duree: appel.issue === 'TERMINE' ? appel.duree ?? 0 : null } },
    },
    select: SELECTION_MESSAGE,
  })) as LigneMessage;
  const auteur = `${m.expediteur.prenom} ${m.expediteur.nom}`;
  return diffuser(me, c, m, destinataires, appel.issue === 'TERMINE'
    ? { luParTous: true }
    : { avis: { titre: `Appel ${appel.video ? 'video' : 'audio'} manque de ${auteur}`, contenu: 'Rappelez depuis la messagerie.' } });
}

/** Ce que la route recoit de multer. */
export interface FichierRecu {
  contenu: Buffer;
  nom: string;
  /** Annonce par le navigateur : ne sert qu'a reconnaitre un son dans un conteneur video. */
  type: string;
}

/**
 * Lot M6a (2026-12-06) : envoyer un fichier, avec une legende facultative.
 *
 * Le fichier est ecrit chiffre avant le message ; si le message ne s'ecrit
 * pas, le fichier est efface : il ne reste jamais un fichier sans message.
 */
export async function envoyerFichier(user: JwtPayload, idConversation: string, recu: FichierRecu, legende = ''): Promise<MessageInterneView> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  const { destinataires } = await destinatairesDe(me, c, []);
  if (!fichiersActives()) throw new ValidationError("L'envoi de fichiers n'est pas encore active sur ce serveur.");
  if (recu.contenu.length === 0) throw new ValidationError('Fichier vide.');
  if (recu.contenu.length > TAILLE_MAX_FICHIER_MESSAGE) throw new ValidationError('Fichier trop volumineux (25 Mo maximum).');

  const nom = nomSur(recu.nom);
  const reconnu = reconnaitreFichier(recu.contenu, nom, recu.type);
  if (!reconnu) {
    throw new ValidationError('Ce type de fichier n est pas accepte : photos, videos, sons, PDF, documents Word, Excel, PowerPoint ou textes.');
  }
  const contenu = reconnu.genre === 'IMAGE' ? await preparerImage(recu.contenu, reconnu.type) : recu.contenu;
  const m = await enregistrerFichier(me.id, idConversation, { contenu, nom, type: reconnu.type, genre: reconnu.genre, duree: null }, legende);
  return diffuser(me, c, m, destinataires);
}

/**
 * Ecrire le fichier chiffre, puis le message qui le porte. Si le message ne
 * s'ecrit pas, le fichier est efface : il ne reste jamais un fichier sans message.
 */
async function enregistrerFichier(
  idExpediteur: string, idConversation: string,
  f: { contenu: Buffer; nom: string; type: string; genre: GenreFichier; duree: number | null }, legende: string,
): Promise<LigneMessage> {
  const idFichier = randomBytes(12).toString('hex');
  await ecrireFichier(idFichier, f.contenu);
  try {
    // S3 (2026-12-07) : deux ecritures de premier niveau, dans une
    // transaction. Le chiffrement des champs ne voit pas une ecriture
    // imbriquee : cree a l'interieur du message, le nom du fichier - qui
    // dit souvent ce qu'il contient - partait en clair.
    return await prisma.$transaction(async (tx) => {
      const message = await tx.messageInterne.create({
        data: { idConversation, idExpediteur, contenu: legende.trim().slice(0, MESSAGE_INTERNE_LONGUEUR_MAX), mentions: [] },
        select: { id: true },
      });
      await tx.fichierMessage.create({
        data: { id: idFichier, idMessage: message.id, nom: f.nom, type: f.type, genre: f.genre, taille: f.contenu.length, duree: f.duree },
        select: { id: true },
      });
      return (await tx.messageInterne.findUniqueOrThrow({ where: { id: message.id }, select: SELECTION_MESSAGE })) as LigneMessage;
    });
  } catch (e) {
    await effacerFichier(idFichier);
    throw e;
  }
}

/** L'extension d'un vocal, d'apres le type lu dans ses octets. */
const EXTENSION_VOCAL: Record<string, string> = {
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/aac': 'aac',
};

/**
 * Lot M6b (2026-12-06) : envoyer un message vocal enregistre dans la page.
 *
 * Ce doit etre du son (lu dans les octets), 8 Mo et 5 minutes au plus. La
 * duree vient du navigateur, qui arrete l'enregistrement a 5 minutes : elle ne
 * sert qu'a l'afficher, la taille borne le reste.
 */
export async function envoyerVocal(user: JwtPayload, idConversation: string, recu: FichierRecu, duree: number): Promise<MessageInterneView> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  const { destinataires } = await destinatairesDe(me, c, []);
  if (!fichiersActives()) throw new ValidationError("L'envoi de fichiers n'est pas encore active sur ce serveur.");
  if (!Number.isInteger(duree) || duree < 1 || duree > DUREE_MAX_VOCAL) {
    throw new ValidationError('Un message vocal dure de 1 seconde a 5 minutes.');
  }
  if (recu.contenu.length === 0) throw new ValidationError('Message vocal vide.');
  if (recu.contenu.length > TAILLE_MAX_VOCAL) throw new ValidationError('Message vocal trop long.');

  // Sur cette route, c'est du son : un conteneur WebM ou MP4 se lit comme tel.
  const declare = recu.type.startsWith('audio/') ? recu.type : 'audio/';
  const reconnu = reconnaitreFichier(recu.contenu, 'vocal', declare);
  if (!reconnu || reconnu.genre !== 'AUDIO') throw new ValidationError("Ce message vocal est illisible : reessayez l'enregistrement.");

  const nom = `message-vocal.${EXTENSION_VOCAL[reconnu.type] ?? 'audio'}`;
  const m = await enregistrerFichier(me.id, idConversation, { contenu: recu.contenu, nom, type: reconnu.type, genre: 'VOCAL', duree }, '');
  return diffuser(me, c, m, destinataires);
}

/**
 * Lot M6a : lire un fichier joint. Seuls ceux qui lisent la conversation le
 * lisent ; supprime ou inconnu, la reponse est la meme.
 */
export async function lireFichier(user: JwtPayload, idFichier: string): Promise<{ contenu: Buffer; nom: string; type: string; genre: string }> {
  const f = await prisma.fichierMessage.findUnique({
    where: { id: idFichier },
    select: { id: true, nom: true, type: true, genre: true, message: { select: { idConversation: true, supprimeLe: true } } },
  });
  if (!f || f.message.supprimeLe) throw new NotFoundError('Fichier introuvable');
  const me = await moi(user);
  await conversationLisible(f.message.idConversation, me);
  return { contenu: await lireFichierDisque(f.id), nom: f.nom, type: f.type, genre: f.genre };
}

/**
 * Le destinataire a la plateforme ouverte : le message lui est parvenu. La
 * coche de l'auteur passe au double gris tout de suite.
 */
async function recuSiConnecte(idDestinataire: string, idConversation: string, envoyeLe: Date, idAuteur: string): Promise<void> {
  try {
    if (!(await estConnecte(idDestinataire))) return;
    await prisma.participantConversation.upsert({
      where: { idConversation_idUtilisateur: { idConversation, idUtilisateur: idDestinataire } },
      // Fil d'equipe jamais ouvert : ce message est non lu, pas l'historique.
      create: { idConversation, idUtilisateur: idDestinataire, recuJusquA: envoyeLe, luJusquA: new Date(envoyeLe.getTime() - 1) },
      update: { recuJusquA: envoyeLe },
    });
    const evenement: EtatConversationEvent = { idConversation, idUtilisateur: idDestinataire, recuJusquA: envoyeLe, luJusquA: null };
    emitToUser(idAuteur, EVENEMENTS.etat, evenement);
  } catch (e) {
    logger.warn('[MESSAGERIE] reception non notee', { erreur: (e as Error).message });
  }
}

/**
 * Supprimer un message : le sien, dans l'heure ; dans le fil d'equipe, le
 * responsable supprime n'importe lequel, a tout moment. Le texte est efface ;
 * le journal d'audit ne garde que qui, quand, et si c'etait l'auteur.
 */
export async function supprimer(user: JwtPayload, idConversation: string, idMessage: string): Promise<void> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  const m = await prisma.messageInterne.findFirst({
    where: { id: idMessage, idConversation },
    select: { id: true, idExpediteur: true, envoyeLe: true, supprimeLe: true },
  });
  if (!m) throw new NotFoundError('Message introuvable');
  if (m.supprimeLe) return;

  const maintenant = new Date();
  const deSonAuteur = m.idExpediteur === me.id;
  const dansLeDelai = maintenant.getTime() - m.envoyeLe.getTime() <= DELAI_SUPPRESSION_MESSAGE_MS;
  const moderation = c.type === TypeConversation.EQUIPE && me.responsable;
  if (!(deSonAuteur && dansLeDelai) && !moderation) {
    throw new ForbiddenError(deSonAuteur
      ? "Un message ne se supprime que dans l'heure qui suit son envoi."
      : 'Seul son auteur supprime ce message.');
  }

  await prisma.messageInterne.update({
    where: { id: m.id },
    data: { contenu: '', mentions: [], supprimeLe: maintenant, supprimePar: me.id },
  });
  // Lot M6a : le fichier joint disparait avec le message, en base et sur le disque.
  const fichier = await prisma.fichierMessage.findUnique({ where: { idMessage: m.id }, select: { id: true } });
  if (fichier) {
    await prisma.fichierMessage.delete({ where: { id: fichier.id } });
    await effacerFichier(fichier.id);
  }
  await prisma.journalAudit.create({
    data: {
      action: 'MESSAGE_INTERNE_SUPPRIME', ressource: 'messages_internes', idRessource: m.id,
      idUtilisateur: me.id, metadonnees: { idConversation, deSonAuteur, avecFichier: !!fichier },
    },
  }).catch((e) => logger.error('[MESSAGERIE] journal de suppression', { erreur: (e as Error).message }));

  const concernes = c.type === TypeConversation.EQUIPE
    ? [...(await membresDe([c.idStructure])).map((u) => u.id), m.idExpediteur]
    : c.participants.map((p) => p.idUtilisateur);
  const evenement: MessageSupprimeEvent = { idConversation, idMessage: m.id };
  for (const id of new Set(concernes)) emitToUser(id, EVENEMENTS.supprime, evenement);
}

/** « X ecrit... » : rien n'est garde, et rien ne part si l'on ne peut pas ecrire ici. */
export async function signalerEcriture(user: JwtPayload, idConversation: string): Promise<void> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  let destinataires: string[];
  if (c.type === TypeConversation.EQUIPE) {
    if (!me.publie) return;
    destinataires = (await membresDe([c.idStructure], me.id)).map((u) => u.id);
  } else {
    destinataires = c.participants.map((p) => p.idUtilisateur).filter((id) => id !== me.id);
  }
  const u = await prisma.utilisateur.findUnique({ where: { id: me.id }, select: { prenom: true } });
  const evenement: EcritureEvent = { idConversation, idUtilisateur: me.id, prenom: u?.prenom ?? '' };
  for (const id of destinataires) emitToUser(id, EVENEMENTS.ecrit, evenement);
}

/** Ceux avec qui j'ai une conversation a deux : ils voient si je suis en ligne. */
async function correspondants(idUtilisateur: string): Promise<string[]> {
  const lignes = await prisma.participantConversation.findMany({
    where: { idConversation: { in: (await prisma.participantConversation.findMany({
      where: { idUtilisateur, conversation: { type: TypeConversation.DIRECTE } },
      select: { idConversation: true },
    })).map((p) => p.idConversation) }, idUtilisateur: { not: idUtilisateur } },
    select: { idUtilisateur: true },
  });
  return [...new Set(lignes.map((l) => l.idUtilisateur))];
}

export async function signalerPresence(idUtilisateur: string, enLigne: boolean): Promise<void> {
  const evenement: PresenceEvent = { idUtilisateur, enLigne };
  for (const id of await correspondants(idUtilisateur)) emitToUser(id, EVENEMENTS.presence, evenement);
}

/**
 * La personne ouvre la plateforme : tout ce qui l'attendait lui est parvenu.
 * Les auteurs voient leur coche simple passer au double gris, et ses
 * correspondants la voient en ligne.
 */
export async function connexion(user: JwtPayload): Promise<void> {
  if (!(ROLES_MESSAGERIE as readonly string[]).includes(user.role)) return;
  const maintenant = new Date();
  // Le fil d'equipe existe pour lui des sa premiere connexion.
  try {
    const idStructure = structureDuMembre(await membre(user.userId));
    if (idStructure) await filEquipe(idStructure, user.userId);
  } catch {
    // Pas de structure : pas de fil d'equipe.
  }

  const participations = await prisma.participantConversation.findMany({
    where: { idUtilisateur: user.userId },
    select: { idConversation: true, recuJusquA: true, luJusquA: true },
  });
  if (participations.length > 0) {
    const enAttente = await prisma.messageInterne.findMany({
      where: {
        idExpediteur: { not: user.userId },
        OR: participations.map((p) => ({ idConversation: p.idConversation, envoyeLe: { gt: p.recuJusquA ?? new Date(0) } })),
      },
      distinct: ['idConversation', 'idExpediteur'],
      select: { idConversation: true, idExpediteur: true },
    });
    await prisma.participantConversation.updateMany({ where: { idUtilisateur: user.userId }, data: { recuJusquA: maintenant } });
    const luDe = new Map(participations.map((p) => [p.idConversation, p.luJusquA]));
    for (const e of enAttente) {
      const evenement: EtatConversationEvent = {
        idConversation: e.idConversation, idUtilisateur: user.userId, recuJusquA: maintenant, luJusquA: luDe.get(e.idConversation) ?? null,
      };
      emitToUser(e.idExpediteur, EVENEMENTS.etat, evenement);
    }
  }
  await signalerPresence(user.userId, true);
}
