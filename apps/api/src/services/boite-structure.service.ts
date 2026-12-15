// La boite de la structure (messagerie, lot 3, 2026-12-05).
//
// **Qui ecrit.** Un visiteur sans compte, depuis la carte des soins ou le QR
// code de la structure : nom, e-mail, sujet, message. C'est une saisie libre
// ouverte a tous, d'ou les defenses du formulaire de contact : un limiteur par
// adresse (index.ts), des champs bornes (le validateur), un champ piege qu'un
// robot remplit seul, et un plafond par structure et par jour. Un robot ecarte
// recoit la meme reponse qu'un humain.
//
// **Qui lit.** Le responsable de la structure (administrateur, titulaire,
// assureur), et le metier de l'accueil ou de la caisse a qui il a confie la
// boite (delegation BOITE_STRUCTURE). Chaque usage d'une delegation va au
// journal d'audit, lectures comprises, comme pour les autres delegations.
//
// **La reponse** part par courriel au visiteur, au nom de la structure ;
// « Repondre a » mene a l'adresse de la structure sur la plateforme (lot 4),
// sinon a son adresse de contact. Elle est gardee, chiffree, sous le message.
//
// **Lot 4** : un courriel ecrit a l'adresse de la structure arrive aussi ici
// (boite-email.service.ts), par le meme depot et sous les memes plafonds.
//
// **Ce qui ne sort jamais.** Le texte du visiteur est chiffre au repos
// (`MessageStructure.message`). Ni la cloche, ni le courriel d'alerte ne le
// recopient : ils disent qu'un message attend, pas ce qu'il dit.
import type {
  EcrireStructureDto,
  FiltreMessagesContact,
  MessageStructureView,
  ModifierMessageContactDto,
  PageBoiteStructureView,
  StructureBoitePubliqueView,
} from '@baobaoheath/shared-types';
import { PERMISSIONS_METIER } from '@baobaoheath/shared-types';

import { env } from '../config/env';
import { Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { adresseComplete, adresseDeLaStructure, domaineBoite, estAdresseDeBoite } from './boite-email.service';
import { estResponsable, membre, structureDuMembre } from './apparence.service';
import { envoyerAlerteBoiteStructure, envoyerReponseBoiteStructure } from './email.service';
import { aLaPermission } from './metiers.service';
import { notifierSansBloquer } from './notification.service';
import { reglagesNotificationsDe } from './notifications-structure-lecture';

/** Les roles qui peuvent tenir la boite : les responsables, et les delegues possibles. */
export const ROLES_BOITE: readonly Role[] = [
  Role.ADMIN_STRUCTURE, Role.PHARMACIEN, Role.ASSUREUR, Role.AGENT_ACCUEIL, Role.CAISSIER,
];

/** Les metiers a qui le responsable peut confier la boite. */
const DELEGUES_POSSIBLES: readonly string[] =
  PERMISSIONS_METIER.find((p) => p.code === 'BOITE_STRUCTURE')?.delegation ?? [];

/**
 * Au-dela, les messages du jour sont ecartes sans bruit : une boite noyee par
 * un envoi en masse ne sert plus a personne. Le limiteur par adresse retient
 * deja un visiteur ; ce plafond retient une attaque venue de partout.
 */
export const PLAFOND_PAR_JOUR = 30;

const PAGE_MAX = 100;

// ── Le cote public ──────────────────────────────────────────────────────

export async function structureOuverte(id: string) {
  const s = await prisma.structureSante.findFirst({
    where: { id, estActive: true, supprimeeLe: null },
    select: { id: true, nom: true, type: true, commune: true, email: true },
  });
  if (!s) throw new NotFoundError('Structure introuvable');
  return s;
}

/** Ce que le formulaire affiche en tete : ce que la structure montre deja sur la carte. */
export async function structurePublique(id: string): Promise<StructureBoitePubliqueView> {
  const s = await structureOuverte(id);
  return { id: s.id, nom: s.nom, type: s.type, commune: s.commune };
}

/** L'espace ou le responsable d'une structure de ce type lit sa boite. */
export function cheminBoite(typeStructure: string): string {
  if (typeStructure === 'PHARMACIE') return '/pharmacien/boite';
  if (typeStructure === 'ASSURANCE') return '/assureur/boite';
  if (typeStructure === 'LABORATOIRE') return '/laboratoire/boite';
  return '/hopital/boite';
}

/** Le lien de la cloche, selon l'espace de celui qui la recoit. */
function lienPour(role: string, typeStructure: string): string {
  if (role === Role.AGENT_ACCUEIL || role === Role.CAISSIER) return '/hopital/boite';
  return cheminBoite(typeStructure);
}

/** Le formulaire public, pour ecrire de nouveau : sur le site des patients. */
export function lienEcrire(idStructure: string): string {
  return `${env.FRONTEND_URL.replace(/\/+$/, '')}/structures/${idStructure}/ecrire`;
}

/** Ceux qui tiennent la boite : le responsable, et les metiers qui l'ont recue. */
async function teneursDeLaBoite(idStructure: string) {
  const candidats = await prisma.utilisateur.findMany({
    where: {
      estActif: true,
      supprimeLe: null,
      OR: [
        { role: { in: [Role.ADMIN_STRUCTURE, Role.ASSUREUR] }, idStructure },
        { role: Role.PHARMACIEN, pharmacienProfile: { idStructure } },
        {
          role: { in: DELEGUES_POSSIBLES as Role[] },
          idStructure,
          metier: { permissions: { has: 'BOITE_STRUCTURE' } },
        },
      ],
    },
    select: {
      id: true, email: true, role: true, idStructure: true,
      medecinProfile: { select: { idStructure: true } },
      pharmacienProfile: { select: { idStructure: true, roleOfficine: true, roleOfficineTemporaire: true, roleOfficineExpireLe: true } },
      ascProfile: { select: { idStructure: true } },
    },
  });
  // Un pharmacien n'est responsable que titulaire (ou titulaire par interim).
  return candidats.filter((u) => u.role !== Role.PHARMACIEN || estResponsable(u as Parameters<typeof estResponsable>[0]));
}

/**
 * Recoit un message du formulaire public. Les teneurs de la boite sont
 * prevenus dans l'application ; la structure l'est par courriel quand sa
 * boite etait vide de non-lus, pour ne pas envoyer un courriel par message.
 */
export async function ecrire(idStructure: string, dto: EcrireStructureDto, maintenant = new Date()): Promise<void> {
  if (dto.site && dto.site.trim() !== '') {
    logger.info('[BOITE] message ecarte par le champ piege');
    return;
  }
  const s = await structureOuverte(idStructure);
  await deposer(s, {
    nom: dto.nom.trim(),
    email: dto.email.trim().toLowerCase(),
    sujet: dto.sujet?.trim() || null,
    message: dto.message.trim(),
  }, maintenant);
}

export type StructureOuverte = Awaited<ReturnType<typeof structureOuverte>>;

/** Ce qui entre dans la boite, d'ou qu'il vienne. */
export interface Depot {
  nom: string;
  email: string;
  sujet: string | null;
  message: string;
  origine?: 'FORMULAIRE' | 'EMAIL';
  piecesJointes?: number;
  idMessageEmail?: string | null;
}

/**
 * Range un message dans la boite, sous le plafond du jour, et previent
 * l'equipe. Rend `false` si le message est ecarte (plafond, ou courriel deja
 * recu).
 */
export async function deposer(s: StructureOuverte, d: Depot, maintenant = new Date()): Promise<boolean> {
  const idStructure = s.id;
  const depuis = new Date(maintenant.getTime() - 24 * 60 * 60 * 1000);
  const [duJour, nonLusAvant] = await Promise.all([
    prisma.messageStructure.count({ where: { idStructure, creeLe: { gte: depuis } } }),
    prisma.messageStructure.count({ where: { idStructure, luLe: null, archiveLe: null } }),
  ]);
  if (duJour >= PLAFOND_PAR_JOUR) {
    logger.warn('[BOITE] plafond du jour atteint, message ecarte', { idStructure });
    return false;
  }

  let m: { id: string };
  try {
    m = await prisma.messageStructure.create({
      data: {
        idStructure,
        nom: d.nom,
        email: d.email,
        sujet: d.sujet,
        message: d.message,
        ...(d.origine ? { origine: d.origine } : {}),
        ...(d.piecesJointes ? { piecesJointes: d.piecesJointes } : {}),
        ...(d.idMessageEmail ? { idMessageEmail: d.idMessageEmail } : {}),
      },
      select: { id: true },
    });
  } catch (e) {
    // Un courriel rejoue (meme Message-ID) : il est deja dans la boite.
    if ((e as { code?: string }).code === 'P2002') return false;
    throw e;
  }

  const teneurs = await teneursDeLaBoite(idStructure);
  for (const t of teneurs) {
    await notifierSansBloquer({
      idUtilisateur: t.id,
      type: 'NOUVEAU_MESSAGE',
      titre: 'Nouveau message pour la structure',
      contenu: `Un visiteur a écrit à ${s.nom}.`,
      lienAction: lienPour(t.role, s.type),
      metadonnees: { idMessageStructure: m.id },
    });
  }

  if (nonLusAvant > 0) return true;
  // Lot B des parametres (2026-12-15) : le responsable peut couper ce courriel.
  if (!(await reglagesNotificationsDe(idStructure)).messagesPublic) return true;
  const responsables = teneurs.filter((t) => !DELEGUES_POSSIBLES.includes(t.role));
  // Si l'e-mail de contact est l'adresse de la boite elle-meme, l'alerte y
  // reviendrait comme un nouveau message et personne ne serait prevenu :
  // elle va alors aux responsables.
  const contact = s.email && !estAdresseDeBoite(s.email) ? s.email : null;
  const destinataires = contact ? [contact] : [...new Set(responsables.map((t) => t.email).filter((e): e is string => !!e))];
  const lienBoite = `${(env.PRO_URL || env.FRONTEND_URL).replace(/\/+$/, '')}${cheminBoite(s.type)}`;
  for (const destinataire of destinataires) {
    await envoyerAlerteBoiteStructure({ destinataire, nomStructure: s.nom, lienBoite }).catch((e) =>
      logger.warn('[BOITE] alerte par courriel non envoyee', { idStructure, erreur: (e as Error).message }),
    );
  }
  return true;
}

// ── Le cote de l'equipe ─────────────────────────────────────────────────

/**
 * Le responsable, ou un metier qui a recu la delegation. Verifie ici, et non
 * par `aLaPermission` seule : elle laisse passer un role que la permission ne
 * concerne pas.
 */
async function acces(user: JwtPayload): Promise<{ idStructure: string; responsable: boolean }> {
  if (!(ROLES_BOITE as readonly string[]).includes(user.role)) {
    throw new ForbiddenError("La boite de la structure n'est pas ouverte a ce compte.");
  }
  const m = await membre(user.userId);
  const idStructure = structureDuMembre(m);
  if (!idStructure) throw new ForbiddenError("Ce compte n'est rattache a aucune structure.");
  if (estResponsable(m)) return { idStructure, responsable: true };
  if (DELEGUES_POSSIBLES.includes(user.role) && (await aLaPermission(user.userId, user.role, 'BOITE_STRUCTURE'))) {
    await prisma.journalAudit.create({
      data: { action: 'DELEGATION_UTILISEE', ressource: 'boite-structure', idUtilisateur: user.userId, metadonnees: { permission: 'BOITE_STRUCTURE' } },
    }).catch((e) => logger.error('[BOITE] journal de delegation', { erreur: (e as Error).message }));
    return { idStructure, responsable: false };
  }
  throw new ForbiddenError('La boite est reservee au responsable de la structure, et a ceux a qui il l a confiee.');
}

const AVEC_REPONSES = {
  reponses: {
    orderBy: { envoyeLe: 'asc' as const },
    select: { id: true, contenu: true, envoyeLe: true, auteur: { select: { prenom: true, nom: true } } },
  },
};

type MessageEnBase = {
  id: string; nom: string; email: string; sujet: string | null; message: string;
  luLe: Date | null; archiveLe: Date | null; creeLe: Date;
  origine: 'FORMULAIRE' | 'EMAIL'; piecesJointes: number;
  reponses: { id: string; contenu: string; envoyeLe: Date; auteur: { prenom: string; nom: string } }[];
};

export function versVue(m: MessageEnBase): MessageStructureView {
  return {
    id: m.id,
    nom: m.nom,
    email: m.email,
    sujet: m.sujet,
    message: m.message,
    origine: m.origine,
    piecesJointes: m.piecesJointes,
    luLe: m.luLe?.toISOString() ?? null,
    archiveLe: m.archiveLe?.toISOString() ?? null,
    creeLe: m.creeLe.toISOString(),
    reponses: m.reponses.map((r) => ({
      id: r.id,
      contenu: r.contenu,
      envoyeLe: r.envoyeLe.toISOString(),
      auteur: `${r.auteur.prenom} ${r.auteur.nom}`.trim(),
    })),
  };
}

const OU: Record<FiltreMessagesContact, object> = {
  NON_LUS: { luLe: null, archiveLe: null },
  TOUS: { archiveLe: null },
  ARCHIVES: { archiveLe: { not: null } },
};

export async function lister(
  user: JwtPayload,
  filtre: FiltreMessagesContact = 'TOUS',
  page = 1,
  limit = 30,
): Promise<PageBoiteStructureView> {
  const { idStructure, responsable } = await acces(user);
  const taille = Math.min(limit, PAGE_MAX);
  const where = { idStructure, ...OU[filtre] };
  const [structure, lignes, total, nonLus] = await Promise.all([
    prisma.structureSante.findUnique({ where: { id: idStructure }, select: { id: true, nom: true, email: true, adresseBoiteModifieeLe: true } }),
    prisma.messageStructure.findMany({
      where, orderBy: { creeLe: 'desc' }, skip: (page - 1) * taille, take: taille, include: AVEC_REPONSES,
    }),
    prisma.messageStructure.count({ where }),
    prisma.messageStructure.count({ where: { idStructure, ...OU.NON_LUS } }),
  ]);
  if (!structure) throw new NotFoundError('Structure introuvable');
  const locale = await adresseDeLaStructure(idStructure);
  return {
    structure: {
      id: structure.id,
      nom: structure.nom,
      email: structure.email,
      adresseBoite: locale ? adresseComplete(locale) : null,
      adresseModifiable: !!locale && responsable && !structure.adresseBoiteModifieeLe,
    },
    messages: (lignes as MessageEnBase[]).map(versVue),
    meta: { total, page, limit: taille, totalPages: Math.ceil(total / taille) },
    nonLus,
  };
}

/** Un message de sa structure, et seulement de la sienne : sinon, introuvable. */
async function messageDe(idStructure: string, id: string) {
  const m = await prisma.messageStructure.findFirst({ where: { id, idStructure }, include: AVEC_REPONSES });
  if (!m) throw new NotFoundError('Message introuvable');
  return m as MessageEnBase;
}

/** Ouvrir un message le marque lu. */
export async function lire(user: JwtPayload, id: string): Promise<MessageStructureView> {
  const { idStructure } = await acces(user);
  const m = await messageDe(idStructure, id);
  if (m.luLe) return versVue(m);
  const maj = await prisma.messageStructure.update({ where: { id }, data: { luLe: new Date() }, include: AVEC_REPONSES });
  return versVue(maj as MessageEnBase);
}

/** Remettre en non lu, archiver, ou sortir des archives. */
export async function modifier(user: JwtPayload, id: string, dto: ModifierMessageContactDto): Promise<MessageStructureView> {
  const { idStructure } = await acces(user);
  const m = await messageDe(idStructure, id);
  const maintenant = new Date();
  const data: { luLe?: Date | null; archiveLe?: Date | null } = {};
  if (dto.lu !== undefined) data.luLe = dto.lu ? m.luLe ?? maintenant : null;
  if (dto.archive !== undefined) data.archiveLe = dto.archive ? m.archiveLe ?? maintenant : null;
  const maj = await prisma.messageStructure.update({ where: { id }, data, include: AVEC_REPONSES });
  return versVue(maj as MessageEnBase);
}

/**
 * Repondre au visiteur. Le courriel part d'abord : s'il echoue, rien n'est
 * enregistre, et l'equipe le voit (l'erreur remonte). La reponse est ensuite
 * gardee sous le message, et le geste ecrit au journal, sans son texte.
 */
export async function repondre(user: JwtPayload, id: string, contenu: string): Promise<MessageStructureView> {
  const { idStructure } = await acces(user);
  const m = await messageDe(idStructure, id);
  const texte = contenu.trim();
  if (!texte) throw new ValidationError('La reponse est vide');
  const structure = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { nom: true, email: true, adresseBoite: true } });
  if (!structure) throw new NotFoundError('Structure introuvable');

  await envoyerReponseBoiteStructure({
    destinataire: m.email,
    nomDestinataire: m.nom,
    nomStructure: structure.nom.replace(/["<>\r\n]/g, ' ').trim(),
    sujet: m.sujet,
    reponse: texte,
    // Lot 4 : la reponse du visiteur revient dans la boite, par l'adresse de la structure.
    repondreA: structure.adresseBoite && domaineBoite() ? adresseComplete(structure.adresseBoite) : structure.email,
    lienEcrire: lienEcrire(idStructure),
  });

  const r = await prisma.reponseMessageStructure.create({
    data: { idMessage: m.id, idAuteur: user.userId, contenu: texte },
    select: { id: true },
  });
  const maj = await prisma.messageStructure.update({
    where: { id: m.id }, data: { luLe: m.luLe ?? new Date() }, include: AVEC_REPONSES,
  });
  await prisma.journalAudit.create({
    data: {
      action: 'BOITE_STRUCTURE_REPONSE', ressource: 'messages_structure', idRessource: m.id,
      idUtilisateur: user.userId, metadonnees: { idReponse: r.id },
    },
  }).catch((e) => logger.error('[BOITE] journal de la reponse', { erreur: (e as Error).message }));
  return versVue(maj as MessageEnBase);
}
