// shared/components/texte-riche — un texte mis en forme des pages publiques
// (lot B, 2026-12-13).
//
// Le texte vient des traductions, ou du super-admin qui l'a change ; ses
// reperes « comme WhatsApp » (*gras*, _italique_, # titre, - liste, liens)
// sont lus par `analyserTexteRiche`, puis construits ici element par element.
//
// **Aucun HTML n'est injecte** : pas d'innerHTML, seulement des elements du
// gabarit et du texte, qu'Angular echappe. Les liens ont ete verifies
// (https, e-mail, telephone, page du site) ; ceux vers un autre site
// s'ouvrent dans un nouvel onglet, sans lui donner la main sur la page.
//
// Usage : `<app-texte-riche class="pub-hero__lead" cle="PUBLIC.FAQ.LEAD" [params]="params()" />`
// a la place du `<p>` d'avant ; `[texte]` sert a l'apercu du super-admin.
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink, UrlTree } from '@angular/router';
import { analyserTexteRiche } from '@baobaoheath/shared-types';
import type { BlocRiche, SegmentRiche } from '@baobaoheath/shared-types';

import { I18nService } from '../../services/i18n.service';

@Component({
  selector: 'app-texte-riche',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './texte-riche.component.html',
  styleUrl: './texte-riche.component.scss',
})
export class TexteRicheComponent {
  private i18n = inject(I18nService);
  private router = inject(Router);

  /** Le nom du texte dans les traductions. */
  readonly cle = input<string>();
  readonly params = input<Record<string, string | number>>();
  /** Un texte donne tel quel (l'apercu) : il passe avant `cle`. */
  readonly texte = input<string>();

  readonly blocs = computed<BlocRiche[]>(() => {
    const direct = this.texte();
    if (direct !== undefined) return analyserTexteRiche(direct);
    const cle = this.cle();
    // `t` lit la langue et les textes du super-admin : l'affichage les suit.
    return cle ? analyserTexteRiche(this.i18n.t(cle, this.params())) : [];
  });

  estInterne(s: SegmentRiche): boolean {
    return !!s.lien && s.lien.startsWith('/');
  }

  /** Une page du site : le routeur, avec son ancre et ses parametres. */
  versPage(lien: string): UrlTree {
    return this.router.parseUrl(lien);
  }
}
