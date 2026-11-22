// shared/components/assistant/assistant.component.ts
//
// L'assistant IA, en bas a droite de tous les ecrans d'un compte connecte
// (decision du 2026-11-22).
//
// Il aide a se servir de la plateforme. Il ne lit aucun dossier et ne donne
// aucun avis medical ; l'ecran le dit avant la premiere question. **La
// conversation ne vit qu'ici** : fermer la page l'efface, le serveur n'en
// garde rien. Sans cle d'IA sur le serveur, le bouton n'apparait pas.
import { Component, ElementRef, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { MessageAssistant } from '@baobaoheath/shared-types';
import { AssistantService } from '../../../core/services/assistant.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Ce que le serveur accepte : 20 messages au plus, 2000 caracteres chacun. */
export const MESSAGES_MAX = 20;
export const LONGUEUR_MAX = 2000;

/**
 * Les derniers echanges seulement, en commencant par une question : une
 * longue conversation n'emporte que sa fin, comme une memoire courte.
 */
export function derniersEchanges(messages: MessageAssistant[]): MessageAssistant[] {
  const fin = messages.slice(-MESSAGES_MAX);
  return fin[0]?.role === 'assistant' ? fin.slice(1) : fin;
}

@Component({
  selector: 'app-assistant',
  standalone: true,
  imports: [FormsModule, TranslatePipe],
  templateUrl: './assistant.component.html',
  styleUrl: './assistant.component.scss',
})
export class AssistantComponent implements OnInit {
  private readonly service = inject(AssistantService);
  private readonly i18n = inject(I18nService);

  readonly longueurMax = LONGUEUR_MAX;
  readonly disponible = signal(false);
  readonly ouvert = signal(false);
  readonly messages = signal<MessageAssistant[]>([]);
  readonly enCours = signal(false);
  readonly erreur = signal('');
  readonly restantes = signal<number | null>(null);
  saisie = '';

  private readonly fil = viewChild<ElementRef<HTMLElement>>('fil');
  private readonly zone = viewChild<ElementRef<HTMLTextAreaElement>>('zone');

  ngOnInit() {
    this.service.etat().subscribe({
      next: (res) => {
        this.disponible.set(!!res.data?.disponible);
        this.restantes.set(res.data?.restantes ?? null);
      },
      // Pas d'assistant plutot qu'un bouton qui ne repond pas.
      error: () => this.disponible.set(false),
    });
  }

  private relireRestantes() {
    this.service.etat().subscribe({ next: (res) => this.restantes.set(res.data?.restantes ?? null), error: () => undefined });
  }

  basculer() {
    this.ouvert.update((o) => !o);
    if (this.ouvert()) setTimeout(() => this.zone()?.nativeElement.focus());
  }

  nouvelle() {
    this.messages.set([]);
    this.erreur.set('');
  }

  peutEnvoyer(): boolean {
    return !this.enCours() && this.saisie.trim().length > 0 && this.restantes() !== 0;
  }

  /** Entree envoie ; Maj+Entree passe a la ligne. */
  touche(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.envoyer();
    }
  }

  envoyer() {
    if (!this.peutEnvoyer()) return;
    const question = this.saisie.trim().slice(0, LONGUEUR_MAX);
    this.saisie = '';
    this.erreur.set('');
    this.messages.update((l) => [...l, { role: 'user', contenu: question }]);
    this.enCours.set(true);
    this.defiler();
    this.service.poser({ messages: derniersEchanges(this.messages()), langue: this.i18n.lang() }).subscribe({
      next: (res) => {
        this.enCours.set(false);
        this.messages.update((l) => [...l, { role: 'assistant', contenu: res.data?.reponse ?? '' }]);
        if (res.data) this.restantes.set(res.data.restantes);
        this.defiler();
      },
      error: (err) => {
        // La question n'a pas eu de reponse : elle sort du fil et revient dans
        // la zone de saisie, pour la renvoyer telle quelle.
        this.enCours.set(false);
        this.messages.update((l) => l.slice(0, -1));
        this.saisie = question;
        const e = err as { status?: number; error?: { error?: string; message?: string } };
        // Trop de questions : le serveur dit s'il en reste aujourd'hui.
        if (e?.status === 429) this.relireRestantes();
        this.erreur.set(e?.error?.error ?? e?.error?.message ?? this.i18n.t('ASSISTANT.ERR'));
      },
    });
  }

  private defiler() {
    setTimeout(() => {
      const el = this.fil()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }
}
