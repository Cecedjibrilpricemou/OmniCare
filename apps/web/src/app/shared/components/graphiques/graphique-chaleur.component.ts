// Une carte de chaleur (2026-12-14) : une grille de lignes et de colonnes
// (les jours et les heures), plus la case est foncee, plus il y a de monde.
//
// Une seule teinte, du clair au fonce, posee sur la carte : la case vide
// reste de la couleur du fond. La souris ou le doigt donnent le nombre ; le
// tableau donne toutes les cases.
import { Component, computed, input, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Cinq marches, du plus clair au plus fonce. */
const MARCHES = 5;

@Component({
  selector: 'app-graphique-chaleur',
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
          @for (c of colonnesVues(); track c) { <th scope="col" class="bb-graph__nombre">{{ colonnes()[c] }}</th> }
        </tr>
      </thead>
      <tbody>
        @for (l of lignes(); track $index; let i = $index) {
          <tr>
            <th scope="row">{{ l }}</th>
            @for (c of colonnesVues(); track c) { <td class="bb-graph__nombre">{{ valeurs()[i]?.[c] ?? 0 | number:'1.0-0' }}</td> }
          </tr>
        }
      </tbody>
    </table>
  </div>
} @else {
  <div class="bb-graph__defile">
    <div class="bb-graph__chaleur" role="img" [attr.aria-label]="titre()" (mouseleave)="survol.set(null)"
         [style.grid-template-columns]="'auto repeat(' + colonnesVues().length + ', minmax(18px, 1fr))'">
      <span></span>
      @for (c of colonnesVues(); track c) { <span class="bb-graph__chaleur-col" aria-hidden="true">{{ colonnes()[c] }}</span> }
      @for (l of lignes(); track $index; let i = $index) {
        <span class="bb-graph__chaleur-ligne" aria-hidden="true">{{ l }}</span>
        @for (c of colonnesVues(); track c) {
          <span class="bb-graph__case" [attr.data-marche]="marche(valeurs()[i]?.[c] ?? 0)"
                [class.bb-graph__case--survol]="survol()?.[0] === i && survol()?.[1] === c"
                (mouseenter)="survol.set([i, c])" (click)="survol.set([i, c])"></span>
        }
      }
    </div>
  </div>
  <div class="bb-graph__chaleur-pied">
    <span class="bb-graph__bulle-titre" data-role="bulle" aria-live="polite">
      @if (survol(); as s) {
        {{ lignes()[s[0]] }} · {{ colonnes()[s[1]] }} : <strong>{{ valeurs()[s[0]]?.[s[1]] ?? 0 | number:'1.0-0' }}</strong> {{ unite() }}
      }
    </span>
    <span class="bb-graph__chaleur-legende" aria-hidden="true">
      {{ 'GRAPHIQUE.MOINS' | translate }}
      @for (m of marches; track m) { <span class="bb-graph__case" [attr.data-marche]="m"></span> }
      {{ 'GRAPHIQUE.PLUS' | translate }}
    </span>
  </div>
}`,
})
export class GraphiqueChaleurComponent {
  readonly titre = input.required<string>();
  /** Les noms des lignes (les jours). */
  readonly lignes = input.required<string[]>();
  /** Les noms des colonnes (les heures). */
  readonly colonnes = input.required<string[]>();
  /** Une valeur par ligne et par colonne. */
  readonly valeurs = input.required<number[][]>();
  readonly enTableau = input(false);
  readonly libelleLigne = input.required<string>();
  /** Ce qu'on compte, apres le nombre de l'infobulle : « visites ». */
  readonly unite = input('');

  readonly marches = Array.from({ length: MARCHES }, (_, i) => i + 1);
  readonly survol = signal<[number, number] | null>(null);

  readonly max = computed(() => Math.max(0, ...this.valeurs().flat()));

  /**
   * Les colonnes montrees : de la premiere a la derniere qui a quelque chose.
   * Les heures de nuit sans personne ne prennent pas la place des autres.
   */
  readonly colonnesVues = computed(() => {
    const n = this.colonnes().length;
    const pleines = Array.from({ length: n }, (_, c) => c).filter((c) => this.valeurs().some((l) => (l[c] ?? 0) > 0));
    if (pleines.length === 0) return [];
    const debut = pleines[0]!;
    const fin = pleines[pleines.length - 1]!;
    return Array.from({ length: fin - debut + 1 }, (_, i) => debut + i);
  });

  /** 0 pour une case vide, puis de 1 (clair) a 5 (fonce). */
  marche(v: number): number {
    const max = this.max();
    if (v <= 0 || max <= 0) return 0;
    return Math.max(1, Math.ceil((v * MARCHES) / max));
  }
}
