// shared/components/nav-rubriques — le menu lateral en rubriques depliantes
// (2026-12-05).
//
// Une rubrique avec une icone est un titre qui se deplie : ses pages
// s'affichent dessous, en retrait, le long d'un trait. Une seule rubrique
// ouverte a la fois ; celle de la page en cours s'ouvre d'elle-meme, y
// compris quand on arrive par un lien. Refermee, elle reste marquee pour
// qu'on sache ou l'on est.
//
// Une rubrique `direct` est un lien seul (le tableau de bord). Une rubrique
// sans icone garde l'ancien affichage : un intitule et ses entrees a plat (le
// menu du personnel).
//
// Barre repliee sur ses icones : les titres disparaissent et toutes les
// entrees restent visibles, comme avant.
//
// Une rubrique vide n'est pas montree ; une rubrique d'une seule entree pour
// ce compte s'affiche en lien direct.
import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { MatListModule } from '@angular/material/list';
import { MatIconModule } from '@angular/material/icon';

import type { RubriqueNav } from '../../../core/navigation/menu-directeur';
import { LayoutService } from '../../services/layout.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** La page `route` est-elle celle de `url` (ou l'une de ses sous-pages) ? */
export function routeCouvre(route: string, url: string): boolean {
  const chemin = url.split(/[?#]/)[0] ?? '';
  return chemin === route || chemin.startsWith(`${route}/`);
}

import { PastilleMessagerieComponent } from '../pastille-messagerie/pastille-messagerie.component';

@Component({
  selector: 'app-nav-rubriques',
  standalone: true,
  imports: [PastilleMessagerieComponent, NgTemplateOutlet, RouterLink, RouterLinkActive, MatListModule, MatIconModule, TranslatePipe],
  templateUrl: './nav-rubriques.component.html',
})
export class NavRubriquesComponent {
  private readonly router = inject(Router);
  readonly layout = inject(LayoutService);

  readonly rubriques = input.required<RubriqueNav[]>();
  /** Une entree a ete choisie : la coquille referme la barre sur mobile. */
  readonly navigue = output<void>();

  private readonly url = toSignal(
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), map((e) => e.urlAfterRedirects)),
    { initialValue: this.router.url },
  );

  /**
   * Ce qui s'affiche (2026-12-05) : une rubrique vide disparait ; une
   * rubrique depliante qui n'a qu'une entree pour ce compte devient un lien
   * direct (un caissier de pharmacie n'a pas de titre a ouvrir pour une page).
   */
  readonly vues = computed<RubriqueNav[]>(() => this.rubriques()
    .filter((r) => r.items.length > 0)
    .map((r) => (r.icon && !r.direct && r.items.length === 1 ? { ...r, direct: true } : r)));

  /** La rubrique de la page en cours, s'il y en a une. */
  readonly active = computed<string | null>(() => {
    const url = this.url();
    const r = this.vues().find((x) => x.icon && !x.direct && x.items.some((i) => routeCouvre(i.route, url)));
    return r?.titreKey ?? null;
  });

  /** La rubrique ouverte : celle de la page en cours, jusqu'a ce qu'on en choisisse une autre. */
  readonly ouverte = linkedSignal<string | null>(() => this.active());

  basculer(r: RubriqueNav): void {
    this.ouverte.update((o) => (o === r.titreKey ? null : r.titreKey));
  }

  /** Un identifiant stable pour relier le titre a son contenu (aria-controls). */
  idDe(r: RubriqueNav): string {
    return `bb-nav-${r.titreKey.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  }
}
