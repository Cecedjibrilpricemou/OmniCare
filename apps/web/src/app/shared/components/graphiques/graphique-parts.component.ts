// Une barre en parts (2026-12-14) : un tout, decoupe en deux ou trois.
// La part s'ecrit dans le bloc quand elle y tient ; la legende donne les noms
// et les nombres ; la souris, le doigt ou le clavier donnent tout.
import { Component, computed, input, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { part } from './graphiques.util';

export interface PartGraphique { libelle: string; valeur: number }

/** En dessous, la part ne s'ecrit pas dans son bloc : elle n'y tiendrait pas. */
const PART_LISIBLE = 12;

@Component({
  selector: 'app-graphique-parts',
  standalone: true,
  imports: [DecimalPipe, TranslatePipe],
  styleUrl: './graphiques.scss',
  template: `
@if (total() === 0) {
  <p class="bb-graph__muet" data-role="rien">{{ 'GRAPHIQUE.RIEN' | translate }}</p>
} @else if (enTableau()) {
  <div class="bb-graph__defile">
    <table class="bb-graph__table" data-role="table">
      <thead>
        <tr>
          <th scope="col">{{ libelleNom() }}</th>
          <th scope="col" class="bb-graph__nombre">{{ 'GRAPHIQUE.NOMBRE' | translate }}</th>
          <th scope="col" class="bb-graph__nombre">{{ 'GRAPHIQUE.PART' | translate }}</th>
        </tr>
      </thead>
      <tbody>
        @for (p of parts(); track $index) {
          <tr><th scope="row">{{ p.libelle }}</th><td class="bb-graph__nombre">{{ p.valeur | number:'1.0-0' }}</td><td class="bb-graph__nombre">{{ partDe(p.valeur) }} %</td></tr>
        }
      </tbody>
    </table>
  </div>
} @else {
  <div class="bb-graph__parts" [attr.aria-label]="titre()" role="group" (mouseleave)="survol.set(null)">
    @if (survol() !== null) {
      @let p = parts()[survol()!];
      <div class="bb-graph__bulle bb-graph__bulle--haut" data-role="bulle" [style.left.%]="milieu(survol()!)">
        <span class="bb-graph__bulle-ligne"><strong>{{ p.valeur | number:'1.0-0' }}</strong> <span>{{ p.libelle }}</span></span>
        <span class="bb-graph__bulle-titre">{{ partDe(p.valeur) }} %</span>
      </div>
    }
    @for (p of parts(); track $index; let k = $index) {
      @if (p.valeur > 0) {
        <span class="bb-graph__part" [class]="'bb-graph__s' + k" [style.flex]="p.valeur + ' 1 0'" tabindex="0"
              [attr.aria-label]="p.libelle + ' : ' + (p.valeur | number:'1.0-0') + ' (' + partDe(p.valeur) + ' %)'"
              (mouseenter)="survol.set(k)" (focus)="survol.set(k)" (blur)="survol.set(null)" (click)="survol.set(k)">
          @if (partDe(p.valeur) >= lisible) { <span aria-hidden="true">{{ partDe(p.valeur) }} %</span> }
        </span>
      }
    }
  </div>
  <ul class="bb-graph__legende bb-graph__parts-legende" data-role="legende">
    @for (p of parts(); track $index; let k = $index) {
      <li><span class="bb-graph__pastille" [class]="'bb-graph__s' + k" aria-hidden="true"></span>{{ p.libelle }} · {{ p.valeur | number:'1.0-0' }}</li>
    }
  </ul>
}`,
})
export class GraphiquePartsComponent {
  readonly titre = input.required<string>();
  readonly parts = input.required<PartGraphique[]>();
  readonly enTableau = input(false);
  readonly libelleNom = input.required<string>();

  readonly lisible = PART_LISIBLE;
  readonly survol = signal<number | null>(null);
  readonly total = computed(() => this.parts().reduce((a, p) => a + p.valeur, 0));

  partDe(v: number): number {
    return part(v, this.total());
  }

  /** Le milieu d'une part, en % de la barre : l'infobulle s'y pose. */
  milieu(k: number): number {
    const total = this.total();
    const avant = this.parts().slice(0, k).reduce((a, p) => a + p.valeur, 0);
    return total > 0 ? ((avant + this.parts()[k]!.valeur / 2) * 100) / total : 0;
  }
}
