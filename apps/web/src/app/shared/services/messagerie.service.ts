// shared/services/messagerie.service.ts — la messagerie interne d'une
// structure (2026-12-05) : les appels, et le nombre de messages non lus que
// le menu affiche. Ce nombre se recharge a l'arrivee d'un message (temps
// reel) et quand une conversation est lue.
import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import type { CollegueView, ConversationView, MessageInterneView } from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { SocketService } from '../../core/services/socket.service';
import { ApiResponse } from '../../core/models/api.model';

/** Les roles qui ont la messagerie (lot 1) ; les medecins viennent au lot 2. */
export const ROLES_MESSAGERIE = [
  'ADMIN_STRUCTURE', 'AGENT_ACCUEIL', 'CAISSIER', 'TECHNICIEN_LABO',
  'PHARMACIEN', 'INFIRMIER', 'ASC', 'ASC_SUPERVISOR', 'ASSUREUR',
  'MEDECIN', 'SAGE_FEMME',
] as const;

/** Un lien de menu vers la messagerie : c'est lui qui porte la pastille. */
export function estLienMessagerie(route: string): boolean {
  return /\/messagerie$/.test(route);
}

@Injectable({ providedIn: 'root' })
export class MessagerieService {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private socket = inject(SocketService);

  /** Les messages non lus, toutes conversations confondues. */
  readonly nonLus = signal(0);
  private ecoute = false;

  /** Suivre les non-lus : une premiere lecture, puis a chaque message recu. */
  suivreNonLus(): void {
    if (this.ecoute) return;
    if (!(ROLES_MESSAGERIE as readonly string[]).includes(this.auth.currentUser()?.role ?? '')) return;
    this.ecoute = true;
    this.rafraichirNonLus();
    this.socket.on<MessageInterneView>('messagerie:message').subscribe(() => this.rafraichirNonLus());
  }

  rafraichirNonLus(): void {
    this.api.get<ApiResponse<{ total: number }>>('/messagerie/non-lus').subscribe({
      next: (r) => this.nonLus.set(r.data?.total ?? 0),
      error: () => undefined,
    });
  }

  /** Les messages qui arrivent en direct. */
  arrivees(): Observable<MessageInterneView> {
    return this.socket.on<MessageInterneView>('messagerie:message');
  }

  collegues(q?: string): Observable<ApiResponse<CollegueView[]>> {
    return this.api.get<ApiResponse<CollegueView[]>>('/messagerie/collegues', q ? { q } : undefined);
  }

  conversations(): Observable<ApiResponse<ConversationView[]>> {
    return this.api.get<ApiResponse<ConversationView[]>>('/messagerie/conversations');
  }

  ouvrir(idCollegue: string): Observable<ApiResponse<ConversationView>> {
    return this.api.post<ApiResponse<ConversationView>>('/messagerie/conversations', { idCollegue });
  }

  messages(idConversation: string, avant?: string): Observable<ApiResponse<MessageInterneView[]>> {
    return this.api.get<ApiResponse<MessageInterneView[]>>(
      `/messagerie/conversations/${encodeURIComponent(idConversation)}/messages`,
      avant ? { avant } : undefined,
    );
  }

  envoyer(idConversation: string, contenu: string): Observable<ApiResponse<MessageInterneView>> {
    return this.api.post<ApiResponse<MessageInterneView>>(
      `/messagerie/conversations/${encodeURIComponent(idConversation)}/messages`, { contenu },
    );
  }

  marquerLu(idConversation: string): Observable<unknown> {
    return this.api.post<unknown>(`/messagerie/conversations/${encodeURIComponent(idConversation)}/lu`, {})
      .pipe(tap(() => this.rafraichirNonLus()));
  }
}
