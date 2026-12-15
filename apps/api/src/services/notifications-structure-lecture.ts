// services/notifications-structure-lecture.ts — ce que la structure a choisi
// de recevoir par courriel, en lecture seule (lot B des parametres,
// 2026-12-15). A part du service : la boite le lit sans dependre de lui.
import type { EvenementNotificationStructure } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';

export type ReglagesNotifications = Record<EvenementNotificationStructure, boolean>;

/** Sans reglage : le message du public seul, comme avant le lot B. */
export const NOTIFICATIONS_PAR_DEFAUT: ReglagesNotifications = {
  messagesPublic: true,
  demandesRendezVous: false,
  ecartsCaisse: false,
  resumeStock: false,
};

export async function reglagesNotificationsDe(idStructure: string): Promise<ReglagesNotifications> {
  const r = await prisma.notificationsStructure.findUnique({
    where: { idStructure },
    select: { messagesPublic: true, demandesRendezVous: true, ecartsCaisse: true, resumeStock: true },
  });
  return r ?? { ...NOTIFICATIONS_PAR_DEFAUT };
}
