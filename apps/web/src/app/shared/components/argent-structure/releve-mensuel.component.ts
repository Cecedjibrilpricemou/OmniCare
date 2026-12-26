// R2 (2026-12-26) : un releve mensuel, detail par jour, imprimable.
import { Component, input } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import type { ReleveMensuelView } from '@baobaoheath/shared-types';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-releve-mensuel',
  standalone: true,
  imports: [DatePipe, DecimalPipe, TranslatePipe],
  template: `
    @if (releve(); as r) {
      <article class="bb-releve">
        <header class="bb-releve__tete">
          <div>
            <strong>{{ r.nomStructure }}</strong> · {{ 'ARGENT.RELEVE_DE' | translate }} {{ r.mois }}
            <p class="bb-releve__etat" [attr.data-arrete]="r.arrete">
              {{ r.arrete ? ('ARGENT.ARRETE_LE' | translate: { date: (r.arreteLe | date:'dd/MM/yyyy') ?? '' }) : ('ARGENT.PROVISOIRE' | translate) }}
            </p>
          </div>
          <button type="button" class="no-print" (click)="imprimer()">{{ 'ARGENT.IMPRIMER' | translate }}</button>
        </header>
        <dl class="bb-releve__totaux">
          <dt>{{ 'ARGENT.ENCAISSE' | translate }}</dt><dd>{{ r.encaisseGnf | number }} GNF</dd>
          <dt>{{ 'ARGENT.REMBOURSE' | translate }}</dt><dd>−{{ r.rembourseGnf | number }} GNF</dd>
          <dt>{{ 'ARGENT.COMMISSION' | translate }}</dt><dd>−{{ r.commissionGnf | number }} GNF</dd>
          @if (r.regularisationGnf) { <dt>{{ 'ARGENT.REGULARISATION' | translate }}</dt><dd>{{ r.regularisationGnf | number }} GNF</dd> }
          <dt class="bb-releve__fort">{{ 'ARGENT.A_REVERSER' | translate }}</dt><dd class="bb-releve__fort">{{ r.aReverserGnf | number }} GNF</dd>
        </dl>
        <p class="bb-releve__aide">{{ 'ARGENT.AIDE_ESPECES' | translate }}</p>
        @if (r.regularisations.length) {
          <ul class="bb-releve__regs">
            @for (g of r.regularisations; track $index) { <li>{{ g.le | date:'dd/MM/yyyy' }} · {{ g.motif }} : {{ g.montantGnf | number }} GNF</li> }
          </ul>
        }
        <table>
          <thead><tr><th>{{ 'ARGENT.JOUR' | translate }}</th><th class="n">{{ 'ARGENT.PAIEMENTS' | translate }}</th><th class="n">{{ 'ARGENT.ENCAISSE' | translate }}</th><th class="n">{{ 'ARGENT.REMBOURSE' | translate }}</th><th class="n">{{ 'ARGENT.COMMISSION' | translate }}</th></tr></thead>
          <tbody>
            @for (j of r.jours; track j.jour) {
              <tr><td>{{ j.jour }}</td><td class="n">{{ j.paiements }}</td><td class="n">{{ j.encaisseGnf | number }}</td><td class="n">{{ j.rembourseGnf | number }}</td><td class="n">{{ j.commissionGnf | number }}</td></tr>
            } @empty { <tr><td colspan="5">{{ 'ARGENT.AUCUN_PAIEMENT' | translate }}</td></tr> }
          </tbody>
        </table>
      </article>
    }
  `,
  styles: [`
    .bb-releve { border: 1px solid #e3e3e3; border-radius: 8px; padding: 1rem; background: #fff; display: grid; gap: .6rem; }
    .bb-releve__tete { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
    .bb-releve__etat { margin: .2rem 0 0; font-size: .8125rem; color: #7a4e00; }
    .bb-releve__etat[data-arrete='true'] { color: #1f4d3a; }
    .bb-releve__totaux { display: grid; grid-template-columns: 1fr auto; gap: .25rem 1rem; margin: 0; max-width: 26rem; }
    .bb-releve__totaux dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
    .bb-releve__fort { font-weight: 700; }
    .bb-releve__aide { margin: 0; font-size: .8125rem; color: #555; }
    .bb-releve__regs { margin: 0; padding-left: 1.1rem; font-size: .875rem; }
    table { width: 100%; border-collapse: collapse; font-size: .875rem; }
    th, td { padding: .3rem; border-bottom: 1px solid #eee; text-align: left; }
    .n { text-align: right; font-variant-numeric: tabular-nums; }
    button { padding: .35rem .8rem; border-radius: 6px; border: 1px solid #c8c8c8; background: #fff; cursor: pointer; font: inherit; }
    @media print { .no-print { display: none; } .bb-releve { border: 0; } }
  `],
})
export class ReleveMensuelComponent {
  readonly releve = input<ReleveMensuelView | null>(null);

  imprimer(): void {
    window.print();
  }
}
