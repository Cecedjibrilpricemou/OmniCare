// services/appareils-personnel.service.ts — les appareils connectes du
// personnel (lot C des parametres, 2026-12-15).
//
// Chacun voit deja les siens dans « Mon compte ». Le responsable de la
// structure voit en plus ceux de son personnel, et peut fermer une session
// ou toutes celles d'un membre : un telephone perdu, un depart, un poste
// partage oublie ouvert. La fermeture prend effet a la requete suivante (le
// jeton d'acces n'est valable qu'avec sa session).
//
// **Ses propres appareils se gerent dans « Mon compte »** : ici, il ne se
// deconnecte pas lui-meme par megarde. Chaque fermeture va au journal d'audit.
import type { AppareilsMembreView } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { NotFoundError, ValidationError } from '../utils/app-error';
import { decrireAppareil } from '../utils/appareil';
import { personnelDe, structureDuResponsable } from './responsable-structure';

/** Au-dela, la liste serait illisible ; les plus recentes d'abord. */
const MAX_SESSIONS = 1000;

const SOI = 'Vos propres appareils se gèrent dans « Mon compte ».';

/** Le personnel connecte, le plus recemment actif d'abord. */
export async function appareilsDuPersonnel(user: JwtPayload): Promise<AppareilsMembreView[]> {
  const idStructure = await structureDuResponsable(user);
  const sessions = await prisma.session.findMany({
    where: { expireLe: { gt: new Date() }, utilisateur: personnelDe(idStructure) },
    orderBy: { creeLe: 'desc' },
    take: MAX_SESSIONS,
    select: {
      id: true, ipAdresse: true, userAgent: true, ouverteLe: true, creeLe: true,
      utilisateur: { select: { id: true, prenom: true, nom: true, role: true } },
    },
  });
  const parMembre = new Map<string, AppareilsMembreView>();
  for (const s of sessions) {
    let m = parMembre.get(s.utilisateur.id);
    if (!m) {
      m = { utilisateur: s.utilisateur, soi: s.utilisateur.id === user.userId, sessions: [] };
      parMembre.set(s.utilisateur.id, m);
    }
    m.sessions.push({
      id: s.id,
      ...decrireAppareil(s.userAgent),
      ipAdresse: s.ipAdresse,
      ouverteLe: s.ouverteLe.toISOString(),
      derniereActivite: s.creeLe.toISOString(),
      courante: s.id === user.sessionId,
    });
  }
  return [...parMembre.values()];
}

async function journaliser(user: JwtPayload, idCible: string, nombre: number, idSession: string | null): Promise<void> {
  await prisma.journalAudit.create({
    data: {
      action: 'SESSIONS_PERSONNEL_FERMEES', ressource: 'utilisateurs', idRessource: idCible, idUtilisateur: user.userId,
      metadonnees: { nombre, ...(idSession ? { idSession } : {}) },
    },
  });
}

/** Fermer une session d'un membre du personnel. */
export async function fermerSessionDuPersonnel(user: JwtPayload, idSession: string): Promise<void> {
  const idStructure = await structureDuResponsable(user);
  const s = await prisma.session.findFirst({
    where: { id: idSession, utilisateur: personnelDe(idStructure) },
    select: { id: true, idUtilisateur: true },
  });
  if (!s) throw new NotFoundError('Session introuvable ou déjà fermée');
  if (s.idUtilisateur === user.userId) throw new ValidationError(SOI);
  const fermee = await prisma.session.deleteMany({ where: { id: s.id, idUtilisateur: s.idUtilisateur } });
  if (fermee.count === 0) throw new NotFoundError('Session introuvable ou déjà fermée');
  await journaliser(user, s.idUtilisateur, 1, s.id);
}

/** Fermer toutes les sessions d'un membre du personnel. */
export async function deconnecterMembre(user: JwtPayload, idUtilisateur: string): Promise<number> {
  const idStructure = await structureDuResponsable(user);
  if (idUtilisateur === user.userId) throw new ValidationError(SOI);
  const cible = await prisma.utilisateur.findFirst({
    where: { AND: [{ id: idUtilisateur }, personnelDe(idStructure)] },
    select: { id: true },
  });
  if (!cible) throw new NotFoundError('Membre du personnel introuvable');
  const { count } = await prisma.session.deleteMany({ where: { idUtilisateur: cible.id } });
  await journaliser(user, cible.id, count, null);
  return count;
}
