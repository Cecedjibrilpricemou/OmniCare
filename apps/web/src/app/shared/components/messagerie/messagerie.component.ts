// shared/components/messagerie — la messagerie interne d'une structure
// (2026-12-05). Une seule page pour tous les espaces du personnel.
//
// A gauche, ses conversations : le fil « Toute l'equipe » en tete, puis les
// conversations a deux, les plus recentes d'abord. « Nouveau message » ouvre
// l'annuaire de son equipe. A droite, la conversation choisie ; sur un
// telephone, l'une ou l'autre.
//
// Le fil d'equipe se lit par tous ; le responsable seul y publie. Une
// conversation avec un collegue parti se relit, sans y ecrire.
//
// Tous les champs sont des signaux : l'application est zoneless.
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import { MESSAGE_INTERNE_LONGUEUR_MAX } from '@baobaoheath/shared-types';
import type { CollegueView, ConversationView, MessageInterneView } from '@baobaoheath/shared-types';

import { AvatarComponent } from '../avatar/avatar.component';
import { MessagerieService } from '../../services/messagerie.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Une page de messages, comme l'API. */
const PAGE = 50;

export function initiales(prenom: string, nom: string): string {
  return `${prenom.charAt(0)}${nom.charAt(0)}`.toUpperCase();
}

@Component({
  selector: 'app-messagerie',
  standalone: true,
  imports: [AvatarComponent, DatePipe, MatButtonModule, TranslatePipe],
  templateUrl: './messagerie.component.html',
  styleUrl: './messagerie.component.scss',
})
export class MessagerieComponent implements OnInit {
  private service = inject(MessagerieService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);
  private detruit = inject(DestroyRef);

  readonly max = MESSAGE_INTERNE_LONGUEUR_MAX;
  readonly initiales = initiales;

  readonly conversations = signal<ConversationView[]>([]);
  readonly chargement = signal(true);
  readonly idActive = signal<string | null>(null);
  readonly active = computed(() => this.conversations().find((c) => c.id === this.idActive()) ?? null);

  readonly fil = signal<MessageInterneView[]>([]);
  readonly chargementFil = signal(false);
  /** Il reste des messages plus anciens a charger. */
  readonly plusAnciens = signal(false);

  readonly brouillon = signal('');
  readonly envoi = signal(false);

  /** L'annuaire de l'equipe, ouvert par « Nouveau message ». */
  readonly annuaireOuvert = signal(false);
  readonly recherche = signal('');
  readonly collegues = signal<CollegueView[]>([]);
  readonly colleguesFiltres = computed(() => {
    const q = this.recherche().trim().toLowerCase();
    return this.collegues().filter((c) => !q || `${c.prenom} ${c.nom} ${c.structure}`.toLowerCase().includes(q));
  });

  ngOnInit() {
    this.service.suivreNonLus();
    this.charger(this.route.snapshot.queryParamMap.get('c'));
    this.service.arrivees().pipe(takeUntilDestroyed(this.detruit)).subscribe((m) => this.recu(m));
  }

  /** Le nom affiche d'une conversation. */
  titre(c: ConversationView): string {
    return c.type === 'EQUIPE' ? this.i18n.t('MESSAGERIE.FIL_EQUIPE') : `${c.autre?.prenom ?? ''} ${c.autre?.nom ?? ''}`.trim();
  }

  charger(aOuvrir: string | null = this.idActive()) {
    this.service.conversations().subscribe({
      next: (r) => {
        const liste = r.data ?? [];
        this.conversations.set(liste);
        this.chargement.set(false);
        if (aOuvrir && liste.some((c) => c.id === aOuvrir) && aOuvrir !== this.idActive()) this.choisir(aOuvrir);
      },
      error: (err) => { this.chargement.set(false); this.erreur(err); },
    });
  }

  choisir(id: string) {
    this.idActive.set(id);
    this.fil.set([]);
    this.brouillon.set('');
    this.annuaireOuvert.set(false);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { c: id }, replaceUrl: true });
    this.chargementFil.set(true);
    this.service.messages(id).subscribe({
      next: (r) => {
        const messages = r.data ?? [];
        this.fil.set(messages);
        this.plusAnciens.set(messages.length === PAGE);
        this.chargementFil.set(false);
        this.lu(id);
      },
      error: (err) => { this.chargementFil.set(false); this.erreur(err); },
    });
  }

  /** Revenir a la liste (telephone). */
  fermer() {
    this.idActive.set(null);
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  remonter() {
    const id = this.idActive();
    const premier = this.fil()[0];
    if (!id || !premier) return;
    this.service.messages(id, new Date(premier.envoyeLe).toISOString()).subscribe({
      next: (r) => {
        const anciens = r.data ?? [];
        this.fil.update((f) => [...anciens, ...f]);
        this.plusAnciens.set(anciens.length === PAGE);
      },
      error: (err) => this.erreur(err),
    });
  }

  envoyer() {
    const id = this.idActive();
    const texte = this.brouillon().trim();
    if (!id || !texte || this.envoi() || !this.active()?.peutEcrire) return;
    this.envoi.set(true);
    this.service.envoyer(id, texte).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.brouillon.set('');
        if (r.data) this.fil.update((f) => [...f, r.data!]);
        this.charger(id);
      },
      error: (err) => { this.envoi.set(false); this.erreur(err); },
    });
  }

  /** Entree envoie ; Maj+Entree passe a la ligne. */
  touche(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.envoyer();
    }
  }

  ouvrirAnnuaire() {
    this.annuaireOuvert.set(true);
    this.recherche.set('');
    this.service.collegues().subscribe({
      next: (r) => this.collegues.set(r.data ?? []),
      error: (err) => this.erreur(err),
    });
  }

  ecrireA(c: CollegueView) {
    this.service.ouvrir(c.id).subscribe({
      next: (r) => {
        if (!r.data) return;
        const conv = r.data;
        this.conversations.update((l) => (l.some((x) => x.id === conv.id) ? l : [...l, conv]));
        this.choisir(conv.id);
      },
      error: (err) => this.erreur(err),
    });
  }

  /** Un message arrive en direct. */
  private recu(m: MessageInterneView) {
    if (m.idConversation === this.idActive()) {
      if (!this.fil().some((x) => x.id === m.id)) this.fil.update((f) => [...f, m]);
      this.lu(m.idConversation);
    }
    this.charger();
  }

  private lu(id: string) {
    this.service.marquerLu(id).subscribe({
      next: () => this.conversations.update((l) => l.map((c) => (c.id === id ? { ...c, nonLus: 0 } : c))),
      error: () => undefined,
    });
  }

  private erreur(err: unknown) {
    const e = err as { status?: number; error?: { error?: string; message?: string } };
    if (e?.status === 0) {
      this.toastr.error(this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE'), this.i18n.t('COMMON.ERROR_TITLE'));
      return;
    }
    this.toastr.error(e?.error?.error ?? e?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
  }
}
