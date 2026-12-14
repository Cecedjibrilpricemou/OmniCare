// La pyramide des ages (2026-12-14) : une ligne par tranche d'age, une
// serie qui pousse a gauche, l'autre a droite, la valeur au bout de chaque
// barre. Les deux cotes partagent la meme echelle.
import { Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslatePipe } from '../../pipes/translate.pipe';

export interface LignePyramide { libelle: string; gauche: number; droite: number }

@Component({
  selector: 'app-graphique-pyramide',
  standalone: true,
  imports: [DecimalPipe, TranslatePipe],
  styleUrl: './graphiques.scss',
  template: `
@if (max() === 0) {
  <p class="bb-graph__muet" data-role="rien">{{ 'GRAPHIQUE.RIEN' | translate }}</p>
} @else if (enTableau()) {
  <div class="bb-graph__defile">
    <table class="bb-graph__table" data-role="table">
      <thead>
        <tr>
          <th scope="col">{{ libelleLigne() }}</th>
          <th scope="col" class="bb-graph__nombre">{{ libelleGauche() }}</th>
          <th scope="col" class="bb-graph__nombre">{{ libelleDroite() }}</th>
          <th scope="col" class="bb-graph__nombre">{{ 'GRAPHIQUE.TOTAL' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        @for (l of lignes(); track l.libelle) {
          <tr>
            <th scope="row">{{ l.libelle }}</th>
            <td class="bb-graph__nombre">{{ l.gauche | number:'1.0-0' }}</td>
            <td class="bb-graph__nombre">{{ l.droite | number:'1.0-0' }}</td>
            <td class="bb-graph__nombre"><strong>{{ l.gauche + l.droite | number:'1.0-0' }}</strong></td>
          </tr>
        }
      </tbody>
    </table>
  </div>
} @else {
  <div class="bb-graph__pyramide" role="img" [attr.aria-label]="titre()">
    <div class="bb-graph__pyr-ligne bb-graph__pyr-tete" data-role="legende">
      <span class="bb-graph__pyr-gauche"><span class="bb-graph__pastille bb-graph__s0" aria-hidden="true"></span>{{ libelleGauche() }}</span>
      <span></span>
      <span class="bb-graph__pyr-droite"><span class="bb-graph__pastille bb-graph__s1" aria-hidden="true"></span>{{ libelleDroite() }}</span>
    </div>
    @for (l of lignesHautBas(); track l.libelle) {
      <div class="bb-graph__pyr-ligne">
        <span class="bb-graph__pyr-gauche">
          @if (l.gauche > 0) { <span class="bb-graph__pyr-barre bb-graph__pyr-barre--gauche bb-graph__s0" [style.width.%]="largeur(l.gauche)"></span> }
          <span class="bb-graph__valeur">{{ l.gauche | number:'1.0-0' }}</span>
        </span>
        <span class="bb-graph__pyr-age">{{ l.libelle }}</span>
        <span class="bb-graph__pyr-droite">
          @if (l.droite > 0) { <span class="bb-graph__pyr-barre bb-graph__pyr-barre--droite bb-graph__s1" [style.width.%]="largeur(l.droite)"></span> }
          <span class="bb-graph__valeur">{{ l.droite | number:'1.0-0' }}</span>
        </span>
      </div>
    }
  </div>
}`,
})
export class GraphiquePyramideComponent {
  readonly titre = input.required<string>();
  /** Les lignes, des plus jeunes aux plus ages. */
  readonly lignes = input.required<LignePyramide[]>();
  readonly enTableau = input(false);
  readonly libelleLigne = input.required<string>();
  readonly libelleGauche = input.required<string>();
  readonly libelleDroite = input.required<string>();

  readonly max = computed(() => Math.max(0, ...this.lignes().flatMap((l) => [l.gauche, l.droite])));
  /** Les plus ages en haut, comme une pyramide. */
  readonly lignesHautBas = computed(() => [...this.lignes()].reverse());

  /** Une barre a zero ne se dessine pas ; la plus longue laisse la place de sa valeur. */
  largeur(v: number): number {
    const max = this.max();
    return max > 0 && v > 0 ? (v * 75) / max : 0;
  }
}
