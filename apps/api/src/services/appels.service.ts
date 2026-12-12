// Lot M7 (2026-12-06) : les appels audio et video de la messagerie.
//
// A deux, de navigateur a navigateur (WebRTC). Le serveur ne fait que :
//   - annoncer l'appel a l'autre (tous ses onglets sonnent) ;
//   - passer, tels quels, les messages de mise en relation (offre, reponse,
//     chemins reseau) entre les deux onglets en appel ;
//   - laisser la trace dans la conversation : « Appel video - 3 min » ou
//     « Appel manque ». Ni le son ni l'image ne passent par ici ; rien n'est
//     enregistre.
//
// L'etat des appels vit en memoire : il n'y a qu'un serveur d'API, et un
// appel ne survit pas a un redemarrage (les deux navigateurs le voient
// couper). L'appele doit avoir la plateforme ouverte : sinon, l'appel est
// tout de suite « manque », et la cloche le lui dit.
import { createHmac, randomBytes } from 'crypto';
import type {
  AppelEntrantEvent, AppelFinEvent, AppelLanceReponse, DonneesSignalAppel, RaisonFinAppel, ServeursAppelView,
} from '@baobaoheath/shared-types';
import { EVENEMENTS_APPEL, SONNERIE_APPEL_MS } from '@baobaoheath/shared-types';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { emitToSocket, emitToUser, estConnecte } from '../realtime/socket.server';
import type { JwtPayload } from '../types/auth.types';
import { preparerAppel, tracerAppel } from './messagerie.service';

/** Un mot de passe de relais vaut 12 heures : un appel ne dure pas plus. */
const VALIDITE_RELAIS_S = 12 * 60 * 60;
/** Une description de session WebRTC tient en quelques Ko ; au-dela, ce n'en est pas une. */
const SDP_MAX = 100_000;
const CANDIDAT_MAX = 2_000;

/**
 * Lot T4 (2026-12-12) : l'appel d'une seance en ligne. Strictement entre le
 * medecin et le patient de la seance : personne d'autre ne peut le rejoindre.
 * Pas de trace dans une conversation ; la seance garde son debut et sa fin.
 */
export interface CrochetsSeance {
  idRendezVous: string;
  /** Le patient (ou le medecin) a decroche. */
  surDecroche(): Promise<void>;
}

interface Appel {
  id: string;
  /** Nul pour l'appel d'une seance en ligne. */
  idConversation: string | null;
  seance: CrochetsSeance | null;
  video: boolean;
  appelant: { user: JwtPayload; socket: string; nom: string };
  appele: { id: string; socket: string | null };
  etat: 'sonne' | 'en_cours';
  debut: number | null;
  minuteur: ReturnType<typeof setTimeout> | null;
}

const appels = new Map<string, Appel>();

/** Pour les tests : repartir de rien. */
export function oublierLesAppels(): void {
  for (const a of appels.values()) if (a.minuteur) clearTimeout(a.minuteur);
  appels.clear();
}

export function appelsEnCours(): number {
  return appels.size;
}

function enAppel(idUtilisateur: string): boolean {
  for (const a of appels.values()) if (a.appelant.user.userId === idUtilisateur || a.appele.id === idUtilisateur) return true;
  return false;
}

function sansBruit(promesse: Promise<unknown>, quoi: string): void {
  promesse.catch((e) => logger.warn(`[APPELS] ${quoi}`, { erreur: (e as Error).message }));
}

/**
 * Les serveurs qui aident deux navigateurs a se joindre. Le relais TURN
 * recoit un mot de passe qui expire (methode « REST » de coturn) : le
 * secret, lui, ne quitte jamais le serveur.
 */
export function serveursAppel(): ServeursAppelView {
  const stun = env.TURN_URLS.filter((u) => u.startsWith('stun:'));
  const turn = env.TURN_URLS.filter((u) => /^turns?:/.test(u));
  const iceServers: ServeursAppelView['iceServers'] = [];
  if (stun.length) iceServers.push({ urls: stun });
  if (turn.length && env.TURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000) + VALIDITE_RELAIS_S}:${randomBytes(6).toString('hex')}`;
    const credential = createHmac('sha1', env.TURN_SECRET).update(username).digest('base64');
    iceServers.push({ urls: turn, username, credential });
  }
  return { iceServers };
}

/** Appeler un collegue. La reponse dit tout de suite s'il ne peut pas sonner. */
export async function lancer(user: JwtPayload, socketId: string, idConversation: string, video: boolean): Promise<AppelLanceReponse> {
  if (enAppel(user.userId)) return { ok: false, raison: 'occupe', message: 'Vous etes deja en appel.' };
  let parties;
  try {
    parties = await preparerAppel(user, idConversation);
  } catch (e) {
    return { ok: false, raison: 'interdit', message: (e as Error).message };
  }
  // Pendant l'attente, un autre onglet a pu lancer un appel.
  if (enAppel(user.userId)) return { ok: false, raison: 'occupe', message: 'Vous etes deja en appel.' };

  const { appelant, idAppele } = parties;
  const manque = (raison: 'occupe' | 'absent', message: string): AppelLanceReponse => {
    sansBruit(tracerAppel(user, idConversation, { video, issue: 'MANQUE', duree: null }), 'trace');
    return { ok: false, raison, message };
  };
  if (enAppel(idAppele)) return manque('occupe', 'Votre collegue est deja en appel. Il verra votre appel manque.');
  if (!(await estConnecte(idAppele))) {
    return manque('absent', "Votre collegue n'a pas la plateforme ouverte. Il verra votre appel manque.");
  }

  const a: Appel = {
    id: randomBytes(12).toString('hex'),
    idConversation, seance: null, video,
    appelant: { user, socket: socketId, nom: `${appelant.prenom} ${appelant.nom}` },
    appele: { id: idAppele, socket: null },
    etat: 'sonne', debut: null, minuteur: null,
  };
  a.minuteur = setTimeout(() => terminer(a, 'sans_reponse'), SONNERIE_APPEL_MS);
  appels.set(a.id, a);
  const entrant: AppelEntrantEvent = { idAppel: a.id, idConversation, video, appelant };
  emitToUser(idAppele, EVENEMENTS_APPEL.entrant, entrant);
  return { ok: true, idAppel: a.id };
}

/**
 * Lot T4 : appeler l'autre partie d'une seance en ligne. Les droits (qui,
 * quelle seance, quand) sont verifies avant, par le service de la seance.
 */
export async function lancerSeance(
  user: JwtPayload,
  socketId: string,
  dto: {
    idAppele: string;
    appelant: AppelEntrantEvent['appelant'];
    video: boolean;
    crochets: CrochetsSeance;
    absent: string;
  },
): Promise<AppelLanceReponse> {
  if (enAppel(user.userId)) return { ok: false, raison: 'occupe', message: 'Vous etes deja en appel.' };
  if (enAppel(dto.idAppele)) return { ok: false, raison: 'occupe', message: "L'autre personne est deja en appel." };
  if (!(await estConnecte(dto.idAppele))) return { ok: false, raison: 'absent', message: dto.absent };
  // Pendant l'attente, un autre onglet a pu lancer un appel.
  if (enAppel(user.userId) || enAppel(dto.idAppele)) return { ok: false, raison: 'occupe', message: 'Un appel est deja en cours.' };

  const a: Appel = {
    id: randomBytes(12).toString('hex'),
    idConversation: null, seance: dto.crochets, video: dto.video,
    appelant: { user, socket: socketId, nom: `${dto.appelant.prenom} ${dto.appelant.nom}` },
    appele: { id: dto.idAppele, socket: null },
    etat: 'sonne', debut: null, minuteur: null,
  };
  a.minuteur = setTimeout(() => terminer(a, 'sans_reponse'), SONNERIE_APPEL_MS);
  appels.set(a.id, a);
  const entrant: AppelEntrantEvent = {
    idAppel: a.id, idConversation: null, idRendezVous: dto.crochets.idRendezVous, video: dto.video, appelant: dto.appelant,
  };
  emitToUser(dto.idAppele, EVENEMENTS_APPEL.entrant, entrant);
  return { ok: true, idAppel: a.id };
}

/** Lot T4 : la seance se termine ou s'interrompt, son appel s'arrete aussi. */
export function terminerAppelsDeLaSeance(idRendezVous: string): void {
  for (const a of [...appels.values()]) {
    if (a.seance?.idRendezVous === idRendezVous) terminer(a, 'raccroche');
  }
}

/** L'appele decroche, depuis un onglet : les autres arretent de sonner. */
export function repondre(user: JwtPayload, socketId: string, idAppel: string): boolean {
  const a = appels.get(idAppel);
  if (!a || a.etat !== 'sonne' || a.appele.id !== user.userId) return false;
  if (a.minuteur) clearTimeout(a.minuteur);
  a.minuteur = null;
  a.etat = 'en_cours';
  a.debut = Date.now();
  a.appele.socket = socketId;
  emitToSocket(a.appelant.socket, EVENEMENTS_APPEL.accepte, { idAppel });
  // Ses autres onglets arretent de sonner ; celui qui a decroche l'ignore.
  emitToUser(a.appele.id, EVENEMENTS_APPEL.fin, { idAppel, raison: 'ailleurs' } satisfies AppelFinEvent);
  if (a.seance) sansBruit(a.seance.surDecroche(), 'debut de seance');
  return true;
}

/** L'appele refuse : pour l'appelant, c'est un appel manque. */
export function refuser(user: JwtPayload, idAppel: string): void {
  const a = appels.get(idAppel);
  if (a && a.etat === 'sonne' && a.appele.id === user.userId) terminer(a, 'refuse');
}

/** Raccrocher : l'appelant qui renonce, ou l'un des deux en cours d'appel. */
export function raccrocher(user: JwtPayload, socketId: string, idAppel: string): void {
  const a = appels.get(idAppel);
  if (!a) return;
  const estAppelant = a.appelant.user.userId === user.userId && a.appelant.socket === socketId;
  const estAppele = a.appele.id === user.userId && (a.etat === 'sonne' || a.appele.socket === socketId);
  if (estAppelant || estAppele) terminer(a, a.etat === 'sonne' && estAppele ? 'refuse' : 'raccroche');
}

/** Un message de mise en relation, passe a l'autre onglet tel quel, s'il a la forme attendue. */
export function relayer(user: JwtPayload, socketId: string, idAppel: string, donnees: unknown): boolean {
  const a = appels.get(idAppel);
  if (!a || a.etat !== 'en_cours' || !a.appele.socket || !signalValide(donnees)) return false;
  let vers: string;
  if (a.appelant.user.userId === user.userId && a.appelant.socket === socketId) vers = a.appele.socket;
  else if (a.appele.id === user.userId && a.appele.socket === socketId) vers = a.appelant.socket;
  else return false;
  emitToSocket(vers, EVENEMENTS_APPEL.signal, { idAppel, donnees });
  return true;
}

function signalValide(d: unknown): d is DonneesSignalAppel {
  if (!d || typeof d !== 'object') return false;
  const x = d as Record<string, unknown>;
  if (x.type === 'offre' || x.type === 'reponse') return typeof x.sdp === 'string' && x.sdp.length > 0 && x.sdp.length <= SDP_MAX;
  if (x.type === 'ice') {
    const c = x.candidat as Record<string, unknown> | null;
    return !!c && typeof c === 'object' && typeof c.candidate === 'string' && c.candidate.length <= CANDIDAT_MAX;
  }
  return false;
}

/** Un onglet se ferme ou perd le reseau : son appel s'arrete. */
export function deconnexion(socketId: string): void {
  for (const a of [...appels.values()]) {
    if (a.appelant.socket === socketId || a.appele.socket === socketId) terminer(a, 'coupe');
  }
}

/**
 * Fin d'un appel : les deux le savent, et la conversation en garde la trace.
 * Decroche : sa duree. Sinon : manque.
 */
function terminer(a: Appel, raison: RaisonFinAppel): void {
  if (!appels.delete(a.id)) return;
  if (a.minuteur) clearTimeout(a.minuteur);
  const fin: AppelFinEvent = { idAppel: a.id, raison };
  emitToSocket(a.appelant.socket, EVENEMENTS_APPEL.fin, fin);
  if (a.appele.socket) emitToSocket(a.appele.socket, EVENEMENTS_APPEL.fin, fin);
  else emitToUser(a.appele.id, EVENEMENTS_APPEL.fin, fin);

  // Une seance en ligne ne laisse pas de trace dans une conversation : elle
  // garde son debut et sa fin, et le journal d'audit sa duree.
  if (!a.idConversation) return;
  const decroche = a.etat === 'en_cours' && a.debut !== null;
  sansBruit(tracerAppel(a.appelant.user, a.idConversation, {
    video: a.video,
    issue: decroche ? 'TERMINE' : 'MANQUE',
    duree: decroche ? Math.max(0, Math.round((Date.now() - a.debut!) / 1000)) : null,
  }), 'trace');
}
