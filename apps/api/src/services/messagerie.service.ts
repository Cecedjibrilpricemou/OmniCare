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
import type { CollegueView, ConversationView, MessageInterneView, Role as RoleVue } from '@baobaoheath/shared-types';
import { Role, TypeConversation } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { emitToUser } from '../realtime/socket.server';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estResponsable, membre, structureDuMembre } from './apparence.service';
import { notifierSansBloquer } from './notification.service';
import { aLaPermission } from './metiers.service';
import { PERMISSIONS_METIER } from '@baobaoheath/shared-types';

/** Les roles qui ont la messagerie. */
export const ROLES_MESSAGERIE: readonly Role[] = [
  Role.ADMIN_STRUCTURE, Role.AGENT_ACCUEIL, Role.CAISSIER, Role.TECHNICIEN_LABO,
  Role.PHARMACIEN, Role.INFIRMIER, Role.ASC, Role.ASC_SUPERVISOR, Role.ASSUREUR,
  // Lot 2 (2026-12-05).
  Role.MEDECIN, Role.SAGE_FEMME,
];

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
  await prisma.participantConversation.upsert({
    where: { idConversation_idUtilisateur: { idConversation: conv.id, idUtilisateur } },
    create: { idConversation: conv.id, idUtilisateur, luJusquA: new Date() },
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
          messages: { orderBy: { envoyeLe: 'desc' }, take: 1, select: { contenu: true, envoyeLe: true, idExpediteur: true } },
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
      dernierMessage: dernier ? { contenu: dernier.contenu, envoyeLe: dernier.envoyeLe, deMoi: dernier.idExpediteur === me.id } : null,
      dernierMessageLe: c.dernierMessageLe,
      nonLus,
      peutEcrire,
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

function vueMessage(
  m: { id: string; idConversation: string; contenu: string; envoyeLe: Date; expediteur: { id: string; prenom: string; nom: string; photoUrl: string | null } },
  idMoi: string,
): MessageInterneView {
  return { ...m, deMoi: m.expediteur.id === idMoi };
}

const SELECTION_MESSAGE = {
  id: true, idConversation: true, contenu: true, envoyeLe: true,
  expediteur: { select: { id: true, prenom: true, nom: true, photoUrl: true } },
} as const;

/** Les messages d'une conversation, du plus ancien au plus recent ; `avant` pour remonter. */
export async function messages(user: JwtPayload, idConversation: string, avant?: Date): Promise<MessageInterneView[]> {
  const me = await moi(user);
  await conversationLisible(idConversation, me);
  const lignes = await prisma.messageInterne.findMany({
    where: { idConversation, ...(avant ? { envoyeLe: { lt: avant } } : {}) },
    orderBy: { envoyeLe: 'desc' },
    take: PAGE_MESSAGES,
    select: SELECTION_MESSAGE,
  });
  return lignes.reverse().map((m) => vueMessage(m, me.id));
}

/** Tout est lu jusqu'a maintenant. */
export async function marquerLu(user: JwtPayload, idConversation: string): Promise<void> {
  const me = await moi(user);
  await conversationLisible(idConversation, me);
  const maintenant = new Date();
  await prisma.participantConversation.upsert({
    where: { idConversation_idUtilisateur: { idConversation, idUtilisateur: me.id } },
    create: { idConversation, idUtilisateur: me.id, luJusquA: maintenant },
    update: { luJusquA: maintenant },
  });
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

/** Envoyer un message. Le texte part tel quel aux destinataires, jamais dans la cloche. */
export async function envoyer(user: JwtPayload, idConversation: string, contenu: string): Promise<MessageInterneView> {
  const me = await moi(user);
  const c = await conversationLisible(idConversation, me);
  const texte = contenu.trim();
  if (!texte) throw new ValidationError('Message vide.');

  let destinataires: string[];
  if (c.type === TypeConversation.EQUIPE) {
    if (!me.publie) throw new ForbiddenError("Seuls le responsable de la structure et ses delegues publient dans le fil de l'equipe.");
    destinataires = (await membresDe([c.idStructure], me.id)).map((u) => u.id);
  } else {
    const idAutre = c.participants.find((p) => p.idUtilisateur !== me.id)?.idUtilisateur;
    const autre = idAutre
      ? ((await prisma.utilisateur.findUnique({ where: { id: idAutre }, select: SELECTION_COLLEGUE })) as LigneCollegue | null)
      : null;
    const { ids } = await familleDe(me.idStructure);
    const s = autre ? structureDe(autre) : null;
    if (!autre || !estDeLaMessagerie(autre) || !s || !ids.includes(s)) {
      throw new ForbiddenError("Ce collegue ne fait plus partie de votre equipe : la conversation reste lisible, mais on n'y ecrit plus.");
    }
    destinataires = [autre.id];
  }

  const m = await prisma.messageInterne.create({
    data: { idConversation, idExpediteur: me.id, contenu: texte },
    select: SELECTION_MESSAGE,
  });
  await prisma.conversation.update({ where: { id: idConversation }, data: { dernierMessageLe: m.envoyeLe } });
  // Ce que j'envoie, je l'ai lu.
  await prisma.participantConversation.upsert({
    where: { idConversation_idUtilisateur: { idConversation, idUtilisateur: me.id } },
    create: { idConversation, idUtilisateur: me.id, luJusquA: m.envoyeLe },
    update: { luJusquA: m.envoyeLe },
  });

  const lignes = await prisma.utilisateur.findMany({
    where: { id: { in: destinataires } },
    select: { id: true, role: true, structure: { select: { type: true } } },
  });
  const auteur = `${m.expediteur.prenom} ${m.expediteur.nom}`;
  for (const d of lignes) {
    emitToUser(d.id, 'messagerie:message', vueMessage(m, d.id));
    await notifierSansBloquer({
      idUtilisateur: d.id,
      type: 'NOUVEAU_MESSAGE',
      titre: c.type === TypeConversation.EQUIPE ? `Annonce de ${auteur}` : `Nouveau message de ${auteur}`,
      // Jamais le texte : la table des notifications n'est pas chiffree.
      contenu: c.type === TypeConversation.EQUIPE ? "Une annonce a l'equipe vous attend dans la messagerie." : 'Un message vous attend dans la messagerie.',
      lienAction: lienMessagerie(d.role, d.structure?.type ?? null, idConversation),
      metadonnees: { idConversation, idMessage: m.id },
    });
  }
  return vueMessage(m, me.id);
}
