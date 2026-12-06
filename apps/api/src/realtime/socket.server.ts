import { espaceDeLaDemande, roleDansLEspace } from '../utils/espace';
import type { Server as HttpServer } from 'http';
import { Server as SocketIoServer, Socket } from 'socket.io';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { ACCESS_COOKIE, verifySessionFromToken } from '../middlewares/auth.middleware';
import { JwtPayload } from '../types/auth.types';

interface AuthenticatedSocket extends Socket {
  data: { user: JwtPayload };
}

let io: SocketIoServer | undefined;

/** Ce qu'un module branche sur chaque connexion (la messagerie, lot 5). */
export type EcouteurConnexion = (socket: Socket, user: JwtPayload) => void;
const ecouteurs: EcouteurConnexion[] = [];

export function surConnexion(ecouteur: EcouteurConnexion): void {
  ecouteurs.push(ecouteur);
}

/** La personne a au moins un onglet ouvert sur la plateforme. Un seul serveur d'API : la salle suffit. */
export async function estConnecte(userId: string): Promise<boolean> {
  if (!io) return false;
  return (await io.in(userRoom(userId)).fetchSockets()).length > 0;
}

function userRoom(userId: string): string {
  return `user:${userId}`;
}

/** Minimal cookie-header parser — Socket.IO handshakes bypass Express's cookie-parser middleware. */
function readCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

export function initSocketServer(httpServer: HttpServer): SocketIoServer {
  io = new SocketIoServer(httpServer, {
    // bb_access is scoped to Path=/api/v1 (least-privilege cookie scoping —
    // see auth-cookies.ts). Socket.IO's default /socket.io/ path sits outside
    // that scope, so the handshake would never carry the cookie. Nesting the
    // WS endpoint under /api/v1 keeps it in-scope on both server and client.
    path: '/api/v1/socket.io',
    cors: {
      origin: env.ALLOWED_ORIGINS,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const token = readCookie(socket.handshake.headers.cookie, ACCESS_COOKIE);
    if (!token) {
      next(new Error('Non authentifié'));
      return;
    }

    try {
      const user = await verifySessionFromToken(token);
      // V2 : le temps reel, comme chaque demande, reste dans l'espace du compte.
      if (!roleDansLEspace(espaceDeLaDemande(socket.handshake.headers), user.role)) {
        next(new Error('Compte hors de cet espace'));
        return;
      }
      (socket as AuthenticatedSocket).data.user = user;
      next();
    } catch {
      next(new Error('Token expiré ou invalide'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const { user } = (socket as AuthenticatedSocket).data;
    socket.join(userRoom(user.userId));
    logger.debug('[WS] connexion établie', { userId: user.userId, socketId: socket.id });

    socket.on('disconnect', () => {
      logger.debug('[WS] déconnexion', { userId: user.userId, socketId: socket.id });
    });

    for (const ecouteur of ecouteurs) {
      try {
        ecouteur(socket, user);
      } catch (e) {
        logger.warn('[WS] ecouteur de connexion en echec', { erreur: (e as Error).message });
      }
    }
  });

  logger.info('[WS] Socket.IO initialisé');
  return io;
}

/** Lot M7 : un evenement pour un seul onglet (celui qui a decroche, par exemple). */
export function emitToSocket(socketId: string, event: string, payload: unknown): void {
  io?.to(socketId).emit(event, payload);
}

/** Push a real-time event to every connected socket of a given user. No-op if a user has no open socket. */
export function emitToUser(userId: string, event: string, payload: unknown): void {
  io?.to(userRoom(userId)).emit(event, payload);
}

/**
 * Ferme toutes les connexions temps reel d'un utilisateur (EF-12-01).
 *
 * **Le trou que cette fonction comble.** Un socket n'est authentifie qu'une
 * fois, a la poignee de main (`io.use` ci-dessus) ; rien ne le revalide
 * ensuite. Un compte suspendu continuait donc de recevoir les notifications
 * de ses patients jusqu'a ce qu'il ferme lui-meme son navigateur — alors que
 * la moindre requete HTTP, elle, lui etait refusee dans la seconde. Constate
 * le 2026-10-03 en lisant le serveur de sockets.
 *
 * On previent avant de couper : sans cela le navigateur se contente de
 * reessayer, et l'utilisateur voit une application qui clignote sans
 * comprendre pourquoi.
 *
 * Rend le nombre de sockets fermes — zero si la personne n'etait pas
 * connectee, ce qui n'est pas une erreur.
 */
export async function deconnecterUtilisateur(userId: string, motif: string): Promise<number> {
  if (!io) return 0;
  const sockets = await io.in(userRoom(userId)).fetchSockets();
  for (const socket of sockets) {
    socket.emit('session:revoquee', { motif });
    socket.disconnect(true);
  }
  if (sockets.length > 0) {
    logger.info('[WS] sockets fermes apres suspension', { userId, nombre: sockets.length });
  }
  return sockets.length;
}
