// shared/components/pastille-messagerie — le nombre de messages non lus, a
// cote du lien « Messagerie » du menu (2026-12-05). Rien pour un autre lien,
// rien quand tout est lu.
import { Component, computed, inject, input } from '@angular/core';

import { MessagerieService, estLienMessagerie } from '../../services/messagerie.service';
import { I18nService } from '../../services/i18n.service';

@Component({
  selector: 'app-pastille-messagerie',
  standalone: true,
  template: `@if (nombre() > 0) {
    <span class="bb-pastille" [attr.aria-label]="i18n.t('MESSAGERIE.NON_LUS', { n: nombre() })">{{ nombre() > 99 ? '99+' : nombre() }}</span>
  }`,
  styles: [`
    :host { display: contents; }
    .bb-pastille {
      display: inline-grid; place-items: center;
      min-width: 20px; height: 20px; padding: 0 6px; margin-left: 8px;
      border-radius: 999px; background: var(--bb-danger); color: #fff;
      font-size: 11px; font-weight: 700; line-height: 1; vertical-align: middle;
    }
  `],
})
export class PastilleMessagerieComponent {
  private messagerie = inject(MessagerieService);
  readonly i18n = inject(I18nService);

  readonly route = input.required<string>();
  readonly nombre = computed(() => (estLienMessagerie(this.route()) ? this.messagerie.nonLus() : 0));

  constructor() {
    this.messagerie.suivreNonLus();
  }
}
