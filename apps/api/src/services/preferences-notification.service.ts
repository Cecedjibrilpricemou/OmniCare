// src/services/preferences-notification.service.ts
//
// P9 : « Mes notifications ». Chaque compte choisit s'il recoit, en plus de
// l'application, des SMS et des courriels, et dans quelle langue.
//
// Ce que la personne ne peut pas couper, et que l'ecran lui dit :
//   - les notifications dans l'application ;
//   - la securite : codes de connexion, mot de passe, changement de numero ;
//   - les alertes critiques (resultat critique d'un patient, escalade) ;
//   - la reponse a sa propre demande (dossier d'agrement, candidature).
// Le tri se fait au point de sortie (`mockSendSms`, `envoyerCourriel`), pas
// ici : un envoi ajoute demain suit le choix sans qu'on y pense.
import type {
  LangueNotification,
  ModifierPreferencesNotificationDto,
  PreferencesNotificationView,
} from '@baobaoheath/shared-types';

import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { NotFoundError } from '../utils/app-error';
import { masquerTelephone } from './telephone.service';

const CHAMPS = { notifSms: true, notifEmail: true, langue: true, telephone: true, email: true } as const;

/** Assez pour reconnaitre son adresse, pas pour la recopier. */
export function masquerEmail(email: string): string {
  const [local, domaine] = email.split('@');
  if (!local || !domaine) return '•••';
  return `${local[0]}${'•'.repeat(Math.max(2, local.length - 1))}@${domaine}`;
}

type Ligne = { notifSms: boolean; notifEmail: boolean; langue: string; telephone: string; email: string | null };

function versVue(u: Ligne): PreferencesNotificationView {
  return {
    sms: u.notifSms,
    email: u.notifEmail,
    langue: (u.langue === 'en' ? 'en' : 'fr') as LangueNotification,
    telephoneMasque: masquerTelephone(u.telephone),
    emailMasque: u.email ? masquerEmail(u.email) : null,
  };
}

export async function lire(idUtilisateur: string): Promise<PreferencesNotificationView> {
  const u = await prisma.utilisateur.findUnique({ where: { id: idUtilisateur }, select: CHAMPS });
  if (!u) throw new NotFoundError('Utilisateur non trouve');
  return versVue(u);
}

export async function modifier(
  idUtilisateur: string,
  dto: ModifierPreferencesNotificationDto,
): Promise<PreferencesNotificationView> {
  const u = await prisma.utilisateur.update({
    where: { id: idUtilisateur },
    data: {
      ...(dto.sms !== undefined ? { notifSms: dto.sms } : {}),
      ...(dto.email !== undefined ? { notifEmail: dto.email } : {}),
      ...(dto.langue !== undefined ? { langue: dto.langue } : {}),
    },
    select: CHAMPS,
  });
  logger.info('[NOTIF] preferences modifiees', { idUtilisateur, ...dto });
  return versVue(u);
}
