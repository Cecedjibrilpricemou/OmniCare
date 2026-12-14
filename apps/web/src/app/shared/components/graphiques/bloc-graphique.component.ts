// Le cadre d'un graphique (2026-12-14) : son titre, une aide facultative, et
// le bouton qui montre les memes chiffres en tableau. Le graphique se place
// dedans et lit `enTableau()` :
//
//   <app-bloc-graphique #b titre="...">
//     <app-graphique-colonnes [enTableau]="b.enTableau()" ... />
//   </app-bloc-graphique>
import { Component, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-bloc-graphique',
  standalone: true,
  imports: [MatButtonModule, TranslatePipe],
  template: `
<section class="bb-graph-bloc" [attr.aria-label]="titre()">
  <div class="bb-graph-bloc__tete">
    <div>
      <h2 class="bb-graph-bloc__titre">{{ titre() }}</h2>
      @if (aide()) { <p class="bb-graph-bloc__aide">{{ aide() }}</p> }
    </div>
    @if (avecTableau()) {
      <button matButton type="button" data-action="tableau" (click)="enTableau.set(!enTableau())" [attr.aria-pressed]="enTableau()">
        <i class="pi" [class.pi-table]="!enTableau()" [class.pi-chart-bar]="enTableau()" aria-hidden="true"></i>
        {{ (enTableau() ? 'GRAPHIQUE.VOIR_GRAPHIQUE' : 'GRAPHIQUE.VOIR_TABLEAU') | translate }}
      </button>
    }
  </div>
  <ng-content />
</section>`,
  styles: `
.bb-graph-bloc {
  display: grid;
  gap: 0.8rem;
  min-width: 0;
  height: 100%;
  align-content: start;
  padding: 1.1rem;
  background: var(--bb-surface-card);
  border: 1px solid var(--bb-border-light);
  border-radius: var(--bb-radius-lg);
  box-sizing: border-box;

  &__tete { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: flex-start; justify-content: space-between; }
  &__titre { margin: 0; font-size: 1.05rem; font-weight: 800; color: var(--bb-text-primary); }
  &__aide { margin: 0.2rem 0 0; font-size: 0.85rem; color: var(--bb-text-secondary); }
}`,
})
export class BlocGraphiqueComponent {
  readonly titre = input.required<string>();
  readonly aide = input<string>('');
  /** Faux quand le graphique n'a rien a montrer : le bouton n'aurait pas de sens. */
  readonly avecTableau = input(true);
  readonly enTableau = signal(false);
}
