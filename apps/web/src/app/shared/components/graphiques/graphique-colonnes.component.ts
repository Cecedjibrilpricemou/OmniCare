// Des colonnes dans le temps (2026-12-14) : une par heure, jour ou mois,
// empilees quand il y a plusieurs series (trois au plus).
//
// La souris, le doigt ou les fleches du clavier montrent une infobulle avec
// chaque serie et le total. Le tableau donne les memes chiffres.
import { Component, computed, inject, input, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { I18nService } from '../../services/i18n.service';
import { graduations, nombreAxe, pasEtiquettes, type SerieGraphique } from './graphiques.util';

/** Un point : son etiquette courte sous l'axe, son nom complet, une valeur par serie. */
export interface PointColonnes { etiquette: string; detail: string; valeurs: number[] }

@Component({
  selector: 'app-graphique-colonnes',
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
          <th scope="col">{{ 'GRAPHIQUE.QUAND' | translate }}</th>
          @for (s of series(); track $index) { <th scope="col" class="bb-graph__nombre">{{ s.libelle }}</th> }
          @if (series().length > 1) { <th scope="col" class="bb-graph__nombre">{{ 'GRAPHIQUE.TOTAL' | translate }}</th> }
        </tr>
      </thead>
      <tbody>
        @for (p of points(); track $index; let i = $index) {
          @if (totaux()[i] > 0) {
            <tr>
              <th scope="row">{{ p.detail }}</th>
              @for (v of p.valeurs; track $index) { <td class="bb-graph__nombre">{{ v | number:'1.0-0' }}{{ suffixe() }}</td> }
              @if (series().length > 1) { <td class="bb-graph__nombre"><strong>{{ totaux()[i] | number:'1.0-0' }}</strong></td> }
            </tr>
          }
        }
      </tbody>
    </table>
  </div>
} @else {
  @if (series().length > 1) {
    <ul class="bb-graph__legende" data-role="legende">
      @for (s of series(); track $index; let k = $index) {
        <li><span class="bb-graph__pastille" [class]="'bb-graph__s' + k" aria-hidden="true"></span>{{ s.libelle }}</li>
      }
    </ul>
  }
  <div class="bb-graph__cadre">
    <div class="bb-graph__axe" aria-hidden="true">
      @for (g of axeHautBas(); track $index) { <span>{{ g }}{{ suffixe() }}</span> }
    </div>
    <div class="bb-graph__zone" tabindex="0" role="img" [attr.aria-label]="titre()"
         (mouseleave)="survol.set(null)" (blur)="survol.set(null)" (keydown)="touche($event)">
      @if (survol() !== null) {
        @let p = points()[survol()!];
        <div class="bb-graph__bulle" data-role="bulle" [style.left.%]="(survol()! + 0.5) * 100 / points().length"
             [class.bb-graph__bulle--droite]="survol()! > points().length / 2">
          <span class="bb-graph__bulle-titre">{{ p.detail }}</span>
          @for (k of ordreBulle(); track k) {
            <span class="bb-graph__bulle-ligne">
              @if (series().length > 1) { <i class="bb-graph__trait" [class]="'bb-graph__s' + k" aria-hidden="true"></i> }
              <strong>{{ p.valeurs[k] | number:'1.0-0' }}{{ suffixe() }}</strong> <span>{{ series()[k].libelle }}</span>
            </span>
          }
          @if (series().length > 1) {
            <span class="bb-graph__bulle-ligne"><strong>{{ totaux()[survol()!] | number:'1.0-0' }}</strong> <span>{{ 'GRAPHIQUE.TOTAL' | translate }}</span></span>
          }
        </div>
      }
      <div class="bb-graph__colonnes" [style.background-size]="'100% ' + 100 / intervalles() + '%'">
        @for (p of points(); track $index; let i = $index) {
          <div class="bb-graph__colonne" [class.bb-graph__colonne--survol]="survol() === i" (mouseenter)="survol.set(i)" (click)="survol.set(i)">
            @for (v of p.valeurs; track $index; let k = $index) {
              @if (v > 0) {
                <span class="bb-graph__segment" [class]="couleur(k)" [class.bb-graph__segment--haut]="k === sommet(p)"
                      [style.height.%]="hauteur(v)"></span>
              }
            }
          </div>
        }
      </div>
      <div class="bb-graph__etiquettes" aria-hidden="true">
        @for (p of points(); track $index; let i = $index) {
          <span>{{ i % pas() === 0 ? p.etiquette : '' }}</span>
        }
      </div>
    </div>
  </div>
}`,
})
export class GraphiqueColonnesComponent {
  private readonly i18n = inject(I18nService);

  readonly titre = input.required<string>();
  readonly series = input.required<SerieGraphique[]>();
  readonly points = input.required<PointColonnes[]>();
  readonly enTableau = input(false);
  /** Ajoute aux valeurs : ' %' pour un taux. */
  readonly suffixe = input('');
  /** Le haut de l'axe ne descend pas sous cette valeur : 100 pour un taux. */
  readonly maxAxe = input(0);

  /** Le point sous la souris, le doigt ou le clavier. */
  readonly survol = signal<number | null>(null);

  readonly totaux = computed(() => this.points().map((p) => p.valeurs.reduce((a, b) => a + b, 0)));
  readonly max = computed(() => Math.max(0, ...this.totaux()));
  private readonly axe = computed(() => graduations(Math.max(this.max(), this.maxAxe())));
  private readonly haut = computed(() => this.axe()[this.axe().length - 1] || 1);
  readonly intervalles = computed(() => Math.max(1, this.axe().length - 1));
  /** Les graduations de haut en bas, comme on les lit. */
  readonly axeHautBas = computed(() => this.axe().map((v) => nombreAxe(v, this.haut(), this.i18n.lang())).reverse());
  readonly pas = computed(() => pasEtiquettes(this.points().length));
  /** L'infobulle suit l'empilement : la serie du haut d'abord. */
  readonly ordreBulle = computed(() => this.series().map((_, k) => k).reverse());

  hauteur(v: number): number {
    return (v * 100) / this.haut();
  }

  couleur(k: number): string {
    return this.series().length > 1 ? `bb-graph__s${k}` : 'bb-graph__seule';
  }

  /** La serie du haut de la pile : elle seule a les coins arrondis. */
  sommet(p: PointColonnes): number {
    for (let k = p.valeurs.length - 1; k >= 0; k--) if (p.valeurs[k]! > 0) return k;
    return -1;
  }

  touche(e: KeyboardEvent): void {
    const n = this.points().length;
    const i = this.survol();
    let suivant: number | null | undefined;
    if (e.key === 'ArrowRight') suivant = i === null ? 0 : Math.min(n - 1, i + 1);
    else if (e.key === 'ArrowLeft') suivant = i === null ? n - 1 : Math.max(0, i - 1);
    else if (e.key === 'Home') suivant = 0;
    else if (e.key === 'End') suivant = n - 1;
    else if (e.key === 'Escape') suivant = null;
    if (suivant === undefined) return;
    e.preventDefault();
    this.survol.set(suivant);
  }
}
