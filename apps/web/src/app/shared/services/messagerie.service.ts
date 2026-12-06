// shared/services/messagerie.service.ts — la messagerie interne d'une
// structure (2026-12-05) : les appels, et le nombre de messages non lus que
// le menu affiche. Ce nombre se recharge a l'arrivee d'un message (temps
// reel) et quand une conversation est lue.
//
// Lot 5 : le son et l'avis a l'arrivee d'un message, ou que l'on soit dans
// l'espace ; « X ecrit... » ; les coches, la presence et la suppression en
// direct.
import { Injectable, Injector, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type {
  CollegueView,
  ConversationView,
  EcritureEvent,
  EtatConversationEvent,
  MessageInterneEvent,
  MessageInterneView,
  MessageSupprimeEvent,
  PresenceEvent,
  RepereLectureView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { SocketService } from '../../core/services/socket.service';
import { ApiResponse } from '../../core/models/api.model';
import { I18nService } from './i18n.service';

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

/** Le reglage du son, garde sur cet appareil. */
const CLE_SON = 'bb-messagerie-son';
/** « X ecrit... » part au plus toutes les deux secondes et demie. */
const INTERVALLE_ECRITURE_MS = 2500;

@Injectable({ providedIn: 'root' })
export class MessagerieService {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private socket = inject(SocketService);
  // L'outil des avis est cherche a l'arrivee d'un message seulement : le
  // menu charge ce service partout, avant que les avis soient prets.
  private injector = inject(Injector);
  private router = inject(Router);
  private i18n = inject(I18nService);

  /** Les messages non lus, toutes conversations confondues. */
  readonly nonLus = signal(0);
  private ecoute = false;

  /** Lot 5 : le son a l'arrivee d'un message. Actif par defaut. */
  readonly sonActif = signal(this.lireReglageSon());
  /** Lot 5 : la conversation affichee a l'ecran ; on n'y affiche pas d'avis. */
  readonly conversationOuverte = signal<string | null>(null);

  private audio: AudioContext | null = null;
  private dernierSignalEcriture = 0;

  /** Suivre les non-lus : une premiere lecture, puis a chaque message recu. */
  suivreNonLus(): void {
    if (this.ecoute) return;
    if (!(ROLES_MESSAGERIE as readonly string[]).includes(this.auth.currentUser()?.role ?? '')) return;
    this.ecoute = true;
    this.rafraichirNonLus();
    this.socket.on<MessageInterneEvent>('messagerie:message').subscribe((m) => {
      this.rafraichirNonLus();
      this.signalerArrivee(m);
    });
  }

  rafraichirNonLus(): void {
    this.api.get<ApiResponse<{ total: number }>>('/messagerie/non-lus').subscribe({
      next: (r) => this.nonLus.set(r.data?.total ?? 0),
      error: () => undefined,
    });
  }

  /** Le son, et un avis si la conversation n'est pas sous les yeux. */
  private signalerArrivee(m: MessageInterneEvent): void {
    // Lot M7 : un appel decroche, on l'a vecu : ni son ni avis.
    if (m.appel?.issue === 'TERMINE') return;
    if (m.appel) {
      const nom = `${m.expediteur.prenom} ${m.expediteur.nom}`;
      const avis = this.injector.get(ToastrService).warning(this.i18n.t('MESSAGERIE.AVIS_OUVRIR'), this.i18n.t('MESSAGERIE.APPEL.AVIS_MANQUE', { nom }), { timeOut: 8000, tapToDismiss: true });
      const lien = m.lien;
      if (lien) avis?.onTap?.subscribe(() => void this.router.navigateByUrl(lien));
      return;
    }
    if (this.sonActif()) this.jouerSon(m.mentionne);
    const sousLesYeux = this.conversationOuverte() === m.idConversation
      && (typeof document === 'undefined' || document.visibilityState === 'visible');
    if (sousLesYeux) return;
    const nom = `${m.expediteur.prenom} ${m.expediteur.nom}`;
    const titre = this.i18n.t(m.mentionne ? 'MESSAGERIE.AVIS_MENTION' : 'MESSAGERIE.AVIS_MESSAGE', { nom });
    const avis = this.injector.get(ToastrService).info(this.i18n.t('MESSAGERIE.AVIS_OUVRIR'), titre, { timeOut: 6000, tapToDismiss: true });
    const lien = m.lien;
    if (lien) avis?.onTap?.subscribe(() => void this.router.navigateByUrl(lien));
  }

  basculerSon(): void {
    const actif = !this.sonActif();
    this.sonActif.set(actif);
    try { localStorage.setItem(CLE_SON, actif ? '1' : '0'); } catch { /* stockage indisponible */ }
    if (actif) this.jouerSon(false);
  }

  private lireReglageSon(): boolean {
    try { return localStorage.getItem(CLE_SON) !== '0'; } catch { return true; }
  }

  /**
   * Deux notes breves, fabriquees sur place : aucun fichier a charger. Une
   * mention monte plus haut. Le navigateur peut refuser tant que la personne
   * n'a pas encore touche la page : on se tait alors, sans erreur.
   */
  jouerSon(mention: boolean): void {
    try {
      const Contexte = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!Contexte) return;
      this.audio ??= new Contexte();
      const ctx = this.audio;
      if (ctx.state === 'suspended') void ctx.resume();
      const notes = mention ? [784, 1046, 1318] : [880, 1175];
      notes.forEach((frequence, i) => {
        const debut = ctx.currentTime + i * 0.11;
        const osc = ctx.createOscillator();
        const volume = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = frequence;
        volume.gain.setValueAtTime(0.0001, debut);
        volume.gain.exponentialRampToValueAtTime(0.18, debut + 0.015);
        volume.gain.exponentialRampToValueAtTime(0.0001, debut + 0.16);
        osc.connect(volume).connect(ctx.destination);
        osc.start(debut);
        osc.stop(debut + 0.18);
      });
    } catch {
      // Pas de son possible ici : l'avis et la pastille suffisent.
    }
  }

  /** Les messages qui arrivent en direct. */
  arrivees(): Observable<MessageInterneEvent> {
    return this.socket.on<MessageInterneEvent>('messagerie:message');
  }

  /** Lot 5 : quelqu'un a recu ou lu une conversation. */
  etats(): Observable<EtatConversationEvent> {
    return this.socket.on<EtatConversationEvent>('messagerie:etat');
  }

  /** Lot 5 : un correspondant ouvre ou ferme la plateforme. */
  presences(): Observable<PresenceEvent> {
    return this.socket.on<PresenceEvent>('messagerie:presence');
  }

  /** Lot 5 : « X ecrit... ». */
  ecritures(): Observable<EcritureEvent> {
    return this.socket.on<EcritureEvent>('messagerie:ecrit');
  }

  /** Lot 5 : un message supprime. */
  suppressions(): Observable<MessageSupprimeEvent> {
    return this.socket.on<MessageSupprimeEvent>('messagerie:supprime');
  }

  /** Lot 5 : dire qu'on ecrit, sans inonder le serveur. */
  signalerEcriture(idConversation: string): void {
    const maintenant = Date.now();
    if (maintenant - this.dernierSignalEcriture < INTERVALLE_ECRITURE_MS) return;
    this.dernierSignalEcriture = maintenant;
    this.socket.emit('messagerie:ecrit', { idConversation });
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

  envoyer(idConversation: string, contenu: string, mentions: string[] = []): Observable<ApiResponse<MessageInterneView>> {
    return this.api.post<ApiResponse<MessageInterneView>>(
      `/messagerie/conversations/${encodeURIComponent(idConversation)}/messages`,
      mentions.length ? { contenu, mentions } : { contenu },
    );
  }

  /**
   * Lot M6a : envoyer un fichier, avec une legende facultative. Le serveur
   * reconnait le type dans les octets ; il refuse ce qu il n accepte pas.
   */
  envoyerFichier(idConversation: string, fichier: File, legende = ''): Observable<ApiResponse<MessageInterneView>> {
    const corps = new FormData();
    corps.append('fichier', fichier, fichier.name);
    if (legende.trim()) corps.append('legende', legende.trim());
    return this.api.post<ApiResponse<MessageInterneView>>(
      `/messagerie/conversations/${encodeURIComponent(idConversation)}/fichiers`, corps,
    );
  }

  /**
   * Lot M6b (2026-12-06) : envoyer un message vocal enregistre dans la page,
   * avec sa duree en secondes (5 minutes au plus).
   */
  envoyerVocal(idConversation: string, son: Blob, duree: number): Observable<ApiResponse<MessageInterneView>> {
    const extension = son.type.includes('mp4') ? 'm4a' : son.type.includes('ogg') ? 'ogg' : 'webm';
    const corps = new FormData();
    corps.append('duree', String(duree));
    corps.append('fichier', son, `message-vocal.${extension}`);
    return this.api.post<ApiResponse<MessageInterneView>>(
      `/messagerie/conversations/${encodeURIComponent(idConversation)}/vocaux`, corps,
    );
  }

  /** Lot M6a : le contenu d un fichier joint, dechiffre par le serveur pour les seuls participants. */
  fichier(idFichier: string): Observable<Blob> {
    return this.api.getBlob(`/messagerie/fichiers/${encodeURIComponent(idFichier)}`);
  }

  supprimer(idConversation: string, idMessage: string): Observable<unknown> {
    return this.api.delete<unknown>(
      `/messagerie/conversations/${encodeURIComponent(idConversation)}/messages/${encodeURIComponent(idMessage)}`,
    );
  }

  reperes(idConversation: string): Observable<ApiResponse<RepereLectureView[]>> {
    return this.api.get<ApiResponse<RepereLectureView[]>>(`/messagerie/conversations/${encodeURIComponent(idConversation)}/reperes`);
  }

  marquerLu(idConversation: string): Observable<unknown> {
    return this.api.post<unknown>(`/messagerie/conversations/${encodeURIComponent(idConversation)}/lu`, {})
      .pipe(tap(() => this.rafraichirNonLus()));
  }
}
