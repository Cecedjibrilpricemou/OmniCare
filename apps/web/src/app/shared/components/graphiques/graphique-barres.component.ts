// Des barres couchees (2026-12-14) : comparer des categories entre elles.
// Le nom a gauche, la barre, la valeur au bout ; la plus grande en tete.
import { Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Une ligne ; `detail` (facultatif) s'ajoute en colonne du tableau et en bulle sur le nom. */
export interface LigneBarres { libelle: string; valeur: number; detail?: string }

@Component({
  selector: 'app-graphique-barres',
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
          <th scope="col">{{ libelleNom() }}</th><th scope="col" class="bb-graph__nombre">{{ libelleValeur() }}</th>
          @if (libelleDetail()) { <th scope="col">{{ libelleDetail() }}</th> }
        </tr>
      </thead>
      <tbody>
        @for (l of lignes(); track l.libelle) {
          <tr>
            <th scope="row">{{ l.libelle }}</th><td class="bb-graph__nombre">{{ l.valeur | number:'1.0-0' }}</td>
            @if (libelleDetail()) { <td>{{ l.detail ?? '' }}</td> }
          </tr>
        }
      </tbody>
    </table>
  </div>
} @else {
  <ul class="bb-graph__barres" [attr.aria-label]="titre()">
    @for (l of lignes(); track l.libelle) {
      <li class="bb-graph__barre-ligne">
        <span class="bb-graph__barre-nom" [attr.title]="l.detail ? l.libelle + ' · ' + l.detail : l.libelle">{{ l.libelle }}</span>
        <span class="bb-graph__barre-piste">
          <span class="bb-graph__barre bb-graph__seule" [style.width.%]="largeur(l.valeur)" aria-hidden="true"></span>
          <span class="bb-graph__valeur">{{ l.valeur | number:'1.0-0' }}</span>
        </span>
      </li>
    }
  </ul>
}`,
})
export class GraphiqueBarresComponent {
  readonly titre = input.required<string>();
  readonly lignes = input.required<LigneBarres[]>();
  readonly enTableau = input(false);
  /** Les en-tetes du tableau. */
  readonly libelleNom = input.required<string>();
  readonly libelleValeur = input.required<string>();
  /** L'en-tete de la colonne `detail` ; vide : pas de colonne. */
  readonly libelleDetail = input('');

  readonly max = computed(() => Math.max(0, ...this.lignes().map((l) => l.valeur)));

  /** La plus grande barre laisse la place de sa valeur au bout. */
  largeur(v: number): number {
    const max = this.max();
    return max > 0 ? (v * 82) / max : 0;
  }
}
