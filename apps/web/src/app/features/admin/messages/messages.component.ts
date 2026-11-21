// features/admin/messages/messages.component.ts
//
// La boite des messages du formulaire de contact de la page d'accueil.
//
// Une liste a gauche, le message ouvert a droite. Ouvrir un message le marque
// lu cote serveur. On repond par courriel, depuis sa propre messagerie : la
// plateforme ne parle pas au nom de l'equipe.
//
// Le texte vient d'un visiteur inconnu : il s'affiche en texte brut (Angular
// l'echappe), jamais en HTML.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ToastrService } from 'ngx-toastr';
import type { FiltreMessagesContact, MessageContactView } from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-messages-contact',
  standalone: true,
  imports: [CommonModule, TranslatePipe, MatCardModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './messages.component.html',
  styleUrl: './messages.component.scss',
})
export class MessagesContactComponent implements OnInit {
  private admin = inject(AdminService);
  private i18n = inject(I18nService);
  private toastr = inject(ToastrService);

  readonly filtres: FiltreMessagesContact[] = ['NON_LUS', 'TOUS', 'ARCHIVES'];

  // On ouvre sur tout ce qui n'est pas archive : un message lu reste a
  // traiter tant qu'on ne l'a pas range.
  filtre = signal<FiltreMessagesContact>('TOUS');
  page = signal(1);
  messages = signal<MessageContactView[]>([]);
  nonLus = signal(0);
  totalPages = signal(0);
  chargement = signal(true);
  erreur = signal('');
  ouvert = signal<MessageContactView | null>(null);

  /** La reponse part de la messagerie de l'operateur, sujet repris. */
  lienReponse = computed(() => {
    const m = this.ouvert();
    if (!m) return '';
    const sujet = `Re: ${m.sujet ?? this.i18n.t('ADMIN.MESSAGES.SANS_SUJET')}`;
    return `mailto:${m.email}?subject=${encodeURIComponent(sujet)}`;
  });

  constructor(iconRegistry: MatIconRegistry) {
    iconRegistry.registerFontClassAlias('pi', 'pi');
  }

  ngOnInit() {
    this.charger();
  }

  choisirFiltre(f: FiltreMessagesContact) {
    this.filtre.set(f);
    this.ouvert.set(null);
    this.charger();
  }

  charger(page = 1) {
    this.page.set(page);
    this.chargement.set(true);
    this.erreur.set('');
    this.admin.messagesContact(this.filtre(), page).subscribe({
      next: (res) => {
        this.messages.set(res.data?.messages ?? []);
        this.nonLus.set(res.data?.nonLus ?? 0);
        this.totalPages.set(res.data?.meta?.totalPages ?? 0);
        this.chargement.set(false);
      },
      error: (err) => {
        this.chargement.set(false);
        this.erreur.set(this.messageDe(err));
      },
    });
  }

  ouvrir(m: MessageContactView) {
    this.ouvert.set(m);
    if (m.luLe) return;
    this.admin.lireMessageContact(m.id).subscribe({
      next: (res) => {
        if (!res.data) return;
        this.remplacer(res.data);
        this.nonLus.update((n) => Math.max(0, n - 1));
      },
      error: (err) => this.toastr.error(this.messageDe(err)),
    });
  }

  marquerNonLu() {
    const m = this.ouvert();
    if (!m) return;
    this.admin.modifierMessageContact(m.id, { lu: false }).subscribe({
      next: () => {
        this.ouvert.set(null);
        this.charger(this.page());
      },
      error: (err) => this.toastr.error(this.messageDe(err)),
    });
  }

  basculerArchive() {
    const m = this.ouvert();
    if (!m) return;
    const archiver = m.archiveLe === null;
    this.admin.modifierMessageContact(m.id, { archive: archiver }).subscribe({
      next: () => {
        this.toastr.success(this.i18n.t(archiver ? 'ADMIN.MESSAGES.ARCHIVE_OK' : 'ADMIN.MESSAGES.DESARCHIVE_OK'));
        this.ouvert.set(null);
        this.charger(this.page());
      },
      error: (err) => this.toastr.error(this.messageDe(err)),
    });
  }

  private remplacer(m: MessageContactView) {
    this.messages.update((l) => l.map((x) => (x.id === m.id ? m : x)));
    if (this.ouvert()?.id === m.id) this.ouvert.set(m);
  }

  private messageDe(err: unknown): string {
    const e = err as { error?: { error?: string; message?: string } };
    return e?.error?.error ?? e?.error?.message ?? this.i18n.t('ADMIN.MESSAGES.ERR');
  }
}
