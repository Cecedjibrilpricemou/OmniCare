// src/services/repli-sms.service.ts
//
// P9 : le SMS en repli. Une notification importante restee non lue dans
// l'application au bout de 30 minutes est signalee par un SMS.
//
// « Importante » veut dire : la personne a quelque chose a faire, et ne le
// sait pas tant qu'elle n'ouvre pas l'application - payer ou recuperer une
// commande, choisir un livreur, repondre a une demande d'acces a son dossier,
// lire un message de son medecin, recevoir un patient oriente, liberer des
// resultats. Une simple information (commande payee, course attribuee) n'en
// est pas une ; un appel qui expire en quelques minutes (commande a servir,
// course ouverte) non plus : un SMS 30 minutes apres arriverait trop tard.
//
// Les regles :
//   - **un seul SMS**, neutre, pour toutes les notifications en attente de la
//     personne : il dit d'aller voir, jamais quoi (EF-11-02) ;
//   - **pas de second SMS** pour ce qu'un SMS a deja couvert : une
//     notification creee avant le dernier SMS parti vers ce numero est reglee
//     (un rappel de rendez-vous, des resultats liberes ont deja le leur) ;
//   - **au plus un SMS toutes les six heures** par numero ; ce qui attend
//     encore partira au passage suivant ;
//   - **rien au-dela de 24 heures** : une vieille notification ne declenche
//     pas de SMS des la mise en service ;
//   - **le choix de la personne** : un SMS ordinaire, coupe si elle a coupe
//     les SMS (le tri est fait au point de sortie).
import type { TypeNotification } from '@baobaoheath/shared-types';

import { prisma } from '../config/prisma';
import { getIdentitePlateforme } from './parametres.service';
import { langueDe, messageNotificationEnAttente, type Langue } from './message-sortant.service';
import { envoyerSmsSimule } from './notification.service';

export const TYPES_IMPORTANTS: readonly TypeNotification[] = [
  // Le patient
  'NOUVEAU_MESSAGE',
  'ORDONNANCE_SIGNEE',
  'ACCES_DOSSIER_DEMANDE',
  'ALERTE_VITALE',
  'DEMANDE_ANALYSE',
  'COMMANDE_A_PAYER',
  'COMMANDE_SANS_PHARMACIE',
  'COMMANDE_PRETE',
  'COMMANDE_ANNULEE',
  'ORDONNANCE_LIGNE_REFUSEE',
  'OFFRE_COURSE',
  'COURSE_SANS_MOTARD',
  // Le soignant
  'ORIENTATION',
  'RESULTATS_DISPONIBLES',
];

export const DELAI_MINUTES = 30;
export const FENETRE_HEURES = 24;
export const INTERVALLE_HEURES = 6;
const LOT = 500;

/**
 * Les messages du formulaire de contact (vers le super admin) restent hors du
 * repli : ils viennent de n'importe qui, et un SMS par message de passage
 * serait une porte ouverte au harcelement.
 */
const LIEN_CONTACT = '/admin/messages';

const MIN = 60_000;
const HEURE = 60 * MIN;

export async function envoyerReplisSms(maintenant = new Date()): Promise<{ sms: number; couvertes: number }> {
  const enAttente = await prisma.notification.findMany({
    where: {
      type: { in: [...TYPES_IMPORTANTS] },
      luLe: null,
      repliSmsLe: null,
      creeLe: { lte: new Date(maintenant.getTime() - DELAI_MINUTES * MIN), gte: new Date(maintenant.getTime() - FENETRE_HEURES * HEURE) },
      NOT: { lienAction: LIEN_CONTACT },
      utilisateur: { estActif: true },
    },
    select: { id: true, creeLe: true, idUtilisateur: true, utilisateur: { select: { telephone: true, langue: true } } },
    orderBy: { creeLe: 'asc' },
    take: LOT,
  });

  const parPersonne = new Map<string, { telephone: string; langue: Langue; notifs: { id: string; creeLe: Date }[] }>();
  for (const n of enAttente) {
    const p = parPersonne.get(n.idUtilisateur) ?? { telephone: n.utilisateur.telephone, langue: langueDe(n.utilisateur), notifs: [] };
    p.notifs.push({ id: n.id, creeLe: n.creeLe });
    parPersonne.set(n.idUtilisateur, p);
  }
  if (parPersonne.size === 0) return { sms: 0, couvertes: 0 };

  const { nomCourt } = await getIdentitePlateforme();
  let sms = 0;
  let couvertes = 0;

  for (const { telephone, langue, notifs } of parPersonne.values()) {
    // Le dernier SMS parti vers ce numero : depuis la plus ancienne
    // notification en attente, ou depuis six heures si c'est plus tot.
    const depuis = Math.min(notifs[0]!.creeLe.getTime(), maintenant.getTime() - INTERVALLE_HEURES * HEURE);
    const dernier = await prisma.envoiSortant.findFirst({
      where: { canal: 'SMS', destinataire: telephone, statut: 'ENVOYE', creeLe: { gte: new Date(depuis) } },
      orderBy: { creeLe: 'desc' },
      select: { creeLe: true },
    });

    // Ce qu'un SMS deja parti a couvert est regle, sans nouveau SMS.
    const dejaCouvertes = dernier ? notifs.filter((n) => n.creeLe <= dernier.creeLe) : [];
    if (dejaCouvertes.length) {
      const r = await prisma.notification.updateMany({
        where: { id: { in: dejaCouvertes.map((n) => n.id) }, repliSmsLe: null },
        data: { repliSmsLe: maintenant },
      });
      couvertes += r.count;
    }
    const restantes = notifs.filter((n) => !dejaCouvertes.includes(n));
    if (!restantes.length) continue;

    // Un SMS il y a moins de six heures : on attend le passage suivant.
    if (dernier && maintenant.getTime() - dernier.creeLe.getTime() < INTERVALLE_HEURES * HEURE) continue;

    // Reserver avant d'envoyer : deux serveurs n'enverront pas deux SMS.
    const reserve = await prisma.notification.updateMany({
      where: { id: { in: restantes.map((n) => n.id) }, repliSmsLe: null },
      data: { repliSmsLe: maintenant },
    });
    if (reserve.count === 0) continue;
    await envoyerSmsSimule(telephone, messageNotificationEnAttente(nomCourt, langue));
    sms++;
  }
  return { sms, couvertes };
}
