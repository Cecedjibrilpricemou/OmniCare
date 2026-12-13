// core/services/socket.service.ts
// Connexion WebSocket temps réel — authentifiée par le même cookie httpOnly
// bb_access que les requêtes HTTP (le serveur le lit dans le handshake).
// Le cycle de vie de la socket suit la session : connectée quand l'utilisateur
// est authentifié, déconnectée sinon (voir l'effect() du constructeur).
//
// 2026-12-13 : elle suit aussi le **compte**. Le serveur retient le compte au
// moment ou la socket s'ouvre, et ne le relit plus. Un autre compte dans le
// meme onglet, et la socket parlait encore au nom du precedent : un appel
// partait au nom de l'ancien compte (« Conversation introuvable »). Quand le
// compte change, la socket est fermee puis rouverte avec le nouveau cookie.
import { Injectable, OnDestroy, effect, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

function resolveSocketOrigin(): string {
  const apiUrl = environment.apiUrl;
  // apiUrl is either absolute ("http://localhost:3000/api/v1") or a
  // same-origin relative path ("/api/v1") in production — strip the
  // "/api/v1" suffix, falling back to the page's own origin.
  const withoutApiSuffix = apiUrl.replace(/\/api\/v1\/?$/, '');
  return withoutApiSuffix || window.location.origin;
}

@Injectable({ providedIn: 'root' })
export class SocketService implements OnDestroy {
  private authService = inject(AuthService);
  private socket: Socket = io(resolveSocketOrigin(), {
    // Must match the server's path (socket.server.ts) — nested under /api/v1
    // so the handshake request stays within the bb_access cookie's Path scope.
    path: '/api/v1/socket.io',
    withCredentials: true,
    autoConnect: false,
  });

  /** Le compte au nom duquel la socket a ete ouverte. */
  private compteOuvert: string | null = null;

  constructor() {
    effect(() => {
      const compte = this.authService.currentUser()?.id ?? null;
      if (!compte) {
        this.compteOuvert = null;
        this.socket.disconnect();
        return;
      }
      if (compte === this.compteOuvert) return;
      // Un autre compte : on ferme d'abord, sinon le serveur garderait l'ancien.
      if (this.compteOuvert !== null) this.socket.disconnect();
      this.compteOuvert = compte;
      this.socket.connect();
    });
  }

  /** Lot T3 : la connexion temps reel est-elle ouverte ? Sinon, les ecrans se rechargent en secours. */
  get connecte(): boolean {
    return this.socket.connected;
  }

  /** Subscribe to a server-emitted event. Unsubscribing detaches the listener. */
  on<T>(event: string): Observable<T> {
    return new Observable<T>((subscriber) => {
      const handler = (payload: T) => subscriber.next(payload);
      this.socket.on(event, handler);
      return () => this.socket.off(event, handler);
    });
  }

  /** Send an event to the server (messagerie, lot 5 : « X ecrit... »). Dropped while offline. */
  emit(event: string, payload: unknown): void {
    if (this.socket.connected) this.socket.emit(event, payload);
  }

  /**
   * Lot M7 : envoyer et attendre l'accuse du serveur (appels). Hors ligne, ou
   * sans reponse a temps, la promesse echoue.
   */
  emitAvecAccuse<T>(event: string, payload: unknown, delaiMs = 10_000): Promise<T> {
    if (!this.socket.connected) return Promise.reject(new Error('hors ligne'));
    return this.socket.timeout(delaiMs).emitWithAck(event, payload) as Promise<T>;
  }

  ngOnDestroy(): void {
    this.socket.disconnect();
  }
}
