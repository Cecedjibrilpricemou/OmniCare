// Securite S1c (2026-12-06) : les appareils connectes d'un compte.
//
// Deux choses :
//   - reconnaitre l'appareil a chaque connexion, et prevenir le titulaire
//     quand un appareil jamais vu ouvre son compte ;
//   - lui montrer ses sessions ouvertes, et le laisser en fermer une, ou
//     toutes sauf celle d'ou il parle.
import type { SessionAppareilView } from '@baobaoheath/shared-types';
import { Prisma } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { NotFoundError, ValidationError } from '../utils/app-error';
import { decrireAppareil, empreinteAppareil, libelleAppareil } from '../utils/appareil';
import { envoyerAlerteNouvelleConnexion } from './email.service';
import { langueDe } from './message-sortant.service';
import { notifierSansBloquer } from './notification.service';

/** « 6 déc. 2026 à 14:05 » : l'heure UTC, qui est celle de Conakry. */
export function dateLisible(date: Date, langue: 'fr' | 'en'): string {
  const jour = date.toLocaleDateString(langue === 'en' ? 'en-GB' : 'fr-FR', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
  const heure = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return langue === 'en' ? `${jour} at ${heure}` : `${jour} à ${heure}`;
}

/**
 * Noter l'appareil d'une connexion reussie. Un appareil deja vu : sa date
 * est mise a jour. Un appareil nouveau : il est retenu, et le titulaire est
 * prevenu s'il avait deja au moins un appareil connu. Le tout premier
 * (inscription, premiere connexion apres la mise en service) ne declenche
 * rien : ce n'est pas une alerte, c'est le debut.
 *
 * Ne fait jamais echouer la connexion : une erreur est seulement journalisee.
 */
export async function reconnaitreAppareil(
  idUtilisateur: string,
  jeton: string | null | undefined,
  contexte: { ipAdresse?: string | null; userAgent?: string | null },
): Promise<void> {
  if (!jeton) return;
  try {
    const jetonHash = empreinteAppareil(jeton);
    const maintenant = new Date();
    const connu = await prisma.appareilConnu.updateMany({
      where: { idUtilisateur, jetonHash },
      data: { derniereVue: maintenant },
    });
    if (connu.count > 0) return;

    const dejaConnus = await prisma.appareilConnu.count({ where: { idUtilisateur } });
    try {
      await prisma.appareilConnu.create({
        data: { idUtilisateur, jetonHash, libelle: libelleAppareil(contexte.userAgent).slice(0, 120) },
      });
    } catch (e) {
      // Deux connexions simultanees du meme appareil : la seconde le trouve deja.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return;
      throw e;
    }
    if (dejaConnus === 0) return;

    await alerterNouvelleConnexion(idUtilisateur, contexte, maintenant);
  } catch (error: unknown) {
    logger.error('[APPAREILS] reconnaissance impossible', {
      idUtilisateur,
      error: error instanceof Error ? error.message : error,
    });
  }
}

async function alerterNouvelleConnexion(
  idUtilisateur: string,
  contexte: { ipAdresse?: string | null; userAgent?: string | null },
  quand: Date,
): Promise<void> {
  const titulaire = await prisma.utilisateur.findUnique({
    where: { id: idUtilisateur },
    select: { email: true, prenom: true, nom: true, langue: true },
  });
  if (!titulaire) return;
  const langue = langueDe(titulaire);
  const appareil = libelleAppareil(contexte.userAgent, langue);
  const date = dateLisible(quand, langue);

  // Dans la plateforme pour tous (le patient sans adresse la voit la), et par
  // courriel quand il y en a un. Ni l'un ni l'autre ne retarde la connexion.
  void notifierSansBloquer({
    idUtilisateur,
    type: 'SECURITE_COMPTE',
    titre: langue === 'en' ? 'New sign-in to your account' : 'Nouvelle connexion à votre compte',
    contenu: langue === 'en'
      ? `Your account was opened from a new device: ${appareil}, ${date}. If it was not you, change your password.`
      : `Votre compte a été ouvert depuis un nouvel appareil : ${appareil}, le ${date}. Si ce n'était pas vous, changez votre mot de passe.`,
  });
  if (titulaire.email) {
    const destinataire = titulaire.email;
    void Promise.resolve()
      .then(() => envoyerAlerteNouvelleConnexion({
        destinataire,
        prenomNom: `${titulaire.prenom} ${titulaire.nom}`,
        appareil,
        quand: date,
        ipAdresse: contexte.ipAdresse ?? null,
        langue,
      }))
      .catch((error: unknown) => logger.error('[APPAREILS] alerte de connexion non envoyee', {
        idUtilisateur,
        error: error instanceof Error ? error.message : error,
      }));
  }
}

/** Les sessions ouvertes du compte, la plus recemment active d'abord. */
export async function mesSessions(idUtilisateur: string, sessionCourante: string): Promise<SessionAppareilView[]> {
  const sessions = await prisma.session.findMany({
    where: { idUtilisateur, expireLe: { gt: new Date() } },
    orderBy: { creeLe: 'desc' },
    select: { id: true, ipAdresse: true, userAgent: true, ouverteLe: true, creeLe: true },
  });
  return sessions.map((s) => ({
    id: s.id,
    ...decrireAppareil(s.userAgent),
    ipAdresse: s.ipAdresse,
    ouverteLe: s.ouverteLe.toISOString(),
    derniereActivite: s.creeLe.toISOString(),
    courante: s.id === sessionCourante,
  }));
}

/**
 * Fermer une session d'un autre appareil. Celle d'ou vient la demande se
 * ferme par « Se deconnecter », qui efface aussi les cookies.
 */
export async function fermerSession(idUtilisateur: string, idSession: string, sessionCourante: string): Promise<void> {
  if (idSession === sessionCourante) {
    throw new ValidationError('Pour cet appareil, utilisez « Se déconnecter ».');
  }
  // Le filtre sur le titulaire : on ne ferme jamais la session d'un autre.
  const fermee = await prisma.session.deleteMany({ where: { id: idSession, idUtilisateur } });
  if (fermee.count === 0) throw new NotFoundError('Session introuvable ou deja fermee');
}

/** Fermer toutes les sessions sauf celle d'ou vient la demande. */
export async function fermerLesAutresSessions(idUtilisateur: string, sessionCourante: string): Promise<number> {
  const fermees = await prisma.session.deleteMany({ where: { idUtilisateur, id: { not: sessionCourante } } });
  return fermees.count;
}
