// shared/components/retour-parametres — « Retour aux parametres » (2026-12-15).
//
// Une carte de la page Parametres ouvre une page qui existait deja (profil,
// horaires, tarifs...). Ces pages n'ont plus d'entree dans la barre de
// gauche : ce lien, pose par le layout au-dessus de la page, ramene a la
// liste des reglages. Il n'apparait que sur une page d'une carte, et
// seulement pour qui a la page Parametres (pas un agent a qui une page est
// deleguee : il y arrive par son menu).
import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';

import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-retour-parametres',
  standalone: true,
  imports: [RouterLink, TranslatePipe],
  template: `
    @if (visible()) {
      <a class="bb-retour-param" [routerLink]="cible()" data-role="retour-parametres">
        <i class="pi pi-arrow-left" aria-hidden="true"></i> {{ 'PARAMETRES.RETOUR' | translate }}
      </a>
    }
  `,
  styles: [`
    .bb-retour-param {
      display: inline-flex; align-items: center; gap: 8px;
      margin-bottom: 14px; padding: 6px 12px;
      border: 1px solid var(--bb-border-light);
      border-radius: var(--bb-radius-pill);
      background: var(--bb-surface-card);
      color: var(--bb-text-secondary);
      font-size: 13.5px; font-weight: 600; text-decoration: none;
      transition: color var(--bb-transition), border-color var(--bb-transition);
    }
    .bb-retour-param:hover { color: var(--bb-primary); border-color: var(--bb-primary); }
    .bb-retour-param:focus-visible { outline: 3px solid var(--bb-focus-ring-color); outline-offset: 2px; }
  `],
})
export class RetourParametresComponent {
  /** Les routes des cartes de la page Parametres ; vide : jamais de lien. */
  readonly routes = input<readonly string[]>([]);
  /** La page Parametres de l'espace. */
  readonly cible = input.required<string>();

  private readonly router = inject(Router);
  private readonly url = signal(this.router.url);

  readonly visible = computed(() => {
    const url = this.url().split(/[?#]/)[0] ?? '';
    return this.routes().some((r) => url === r || url.startsWith(`${r}/`));
  });

  constructor() {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((e) => this.url.set(e.urlAfterRedirects));
  }
}
