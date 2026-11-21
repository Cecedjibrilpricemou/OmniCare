// src/services/contact.service.ts
//
// Les messages du formulaire de contact de la page d'accueil.
//
// Le formulaire ouvrait jusqu'ici le client de messagerie du visiteur, sans
// rien transmettre a la plateforme. Ses messages arrivent maintenant dans une
// boite que le super administrateur lit depuis son interface.
//
// **C'est la seule saisie libre ouverte a tous**, d'ou ses defenses : un
// limiteur par adresse (index.ts), des champs bornes (le validateur), et un
// champ piege que seul un robot remplit. Un robot pris au piege recoit la
// meme reponse qu'un humain : rien ne lui dit qu'il a ete ecarte.
import type {
  EnvoyerMessageContactDto,
  FiltreMessagesContact,
  MessageContactView,
  ModifierMessageContactDto,
  PageMessagesContactView,
} from '@baobaoheath/shared-types';

import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { NotFoundError } from '../utils/app-error';
import { notifierSansBloquer } from './notification.service';

type MessageEnBase = {
  id: string;
  nom: string;
  email: string;
  sujet: string | null;
  message: string;
  luLe: Date | null;
  archiveLe: Date | null;
  creeLe: Date;
};

export function versVue(m: MessageEnBase): MessageContactView {
  return {
    id: m.id,
    nom: m.nom,
    email: m.email,
    sujet: m.sujet,
    message: m.message,
    luLe: m.luLe?.toISOString() ?? null,
    archiveLe: m.archiveLe?.toISOString() ?? null,
    creeLe: m.creeLe.toISOString(),
  };
}

/**
 * Recoit un message du formulaire public.
 *
 * Les super administrateurs sont prevenus dans l'application. La
 * notification ne reprend **rien** de ce que le visiteur a ecrit : un texte
 * tape par n'importe qui n'a pas a s'afficher dans la cloche d'un compte
 * d'administration. Le message se lit dans la boite.
 */
export async function recevoir(dto: EnvoyerMessageContactDto): Promise<void> {
  if (dto.site && dto.site.trim() !== '') {
    logger.info('[CONTACT] message ecarte par le champ piege');
    return;
  }
  const m = await prisma.messageContact.create({
    data: {
      nom: dto.nom.trim(),
      email: dto.email.trim().toLowerCase(),
      sujet: dto.sujet?.trim() || null,
      message: dto.message.trim(),
    },
  });
  const admins = await prisma.utilisateur.findMany({
    where: { role: 'SUPER_ADMIN', estActif: true },
    select: { id: true },
  });
  for (const a of admins) {
    await notifierSansBloquer({
      idUtilisateur: a.id,
      type: 'NOUVEAU_MESSAGE',
      titre: 'Nouveau message de contact',
      contenu: "Un visiteur a écrit depuis la page d'accueil.",
      lienAction: '/admin/messages',
      metadonnees: { idMessageContact: m.id },
    });
  }
}

const OU: Record<FiltreMessagesContact, object> = {
  NON_LUS: { luLe: null, archiveLe: null },
  TOUS: { archiveLe: null },
  ARCHIVES: { archiveLe: { not: null } },
};

export async function lister(
  filtre: FiltreMessagesContact = 'TOUS',
  page = 1,
  limit = 30,
): Promise<PageMessagesContactView> {
  const where = OU[filtre];
  const [lignes, total, nonLus] = await Promise.all([
    prisma.messageContact.findMany({ where, orderBy: { creeLe: 'desc' }, skip: (page - 1) * limit, take: limit }),
    prisma.messageContact.count({ where }),
    prisma.messageContact.count({ where: OU.NON_LUS }),
  ]);
  return {
    messages: lignes.map(versVue),
    meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    nonLus,
  };
}

/** Ouvrir un message le marque lu. */
export async function lire(id: string): Promise<MessageContactView> {
  const m = await prisma.messageContact.findUnique({ where: { id } });
  if (!m) throw new NotFoundError('Message introuvable');
  if (m.luLe) return versVue(m);
  return versVue(await prisma.messageContact.update({ where: { id }, data: { luLe: new Date() } }));
}

/** Remettre en non lu, archiver, ou sortir des archives. */
export async function modifier(id: string, dto: ModifierMessageContactDto): Promise<MessageContactView> {
  const m = await prisma.messageContact.findUnique({ where: { id } });
  if (!m) throw new NotFoundError('Message introuvable');
  const maintenant = new Date();
  const data: { luLe?: Date | null; archiveLe?: Date | null } = {};
  if (dto.lu !== undefined) data.luLe = dto.lu ? m.luLe ?? maintenant : null;
  if (dto.archive !== undefined) data.archiveLe = dto.archive ? m.archiveLe ?? maintenant : null;
  return versVue(await prisma.messageContact.update({ where: { id }, data }));
}
