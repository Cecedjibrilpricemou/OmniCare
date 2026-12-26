// PH4 (2026-12-26) : le bon de commande ou le bon de retour, a imprimer.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import type { CommandeFournisseurView, RetourFournisseurView } from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-bon-achat',
  standalone: true,
  imports: [DatePipe, DecimalPipe, TranslatePipe],
  template: `
    <div class="bb-bon">
      <div class="bb-bon__actions no-print">
        <button type="button" (click)="retour()">{{ 'ACHATS.RETOUR_ACHATS' | translate }}</button>
        <button type="button" (click)="imprimer()">{{ 'PHARMACIEN.Z.IMPRIMER' | translate }}</button>
      </div>
      @if (erreur()) { <p role="alert">{{ erreur() }}</p> }
      @if (commande(); as c) {
        <article class="bb-bon__feuille">
          <header>
            <h1>{{ 'ACHATS.BON_COMMANDE' | translate }} {{ c.numero }}</h1>
            <p><strong>{{ c.nomStructure }}</strong></p>
            <p>{{ 'ACHATS.FOURNISSEUR' | translate }} : {{ c.fournisseur.nom }}@if (c.fournisseur.telephone) { · {{ c.fournisseur.telephone }} }</p>
            <p>{{ c.creeLe | date:'dd/MM/yyyy' }} · {{ 'ACHATS.DELAI' | translate }} : {{ c.fournisseur.delaiPaiementJours }} {{ 'ACHATS.JOURS' | translate }}</p>
          </header>
          <table>
            <thead><tr><th>{{ 'ACHATS.PRODUIT' | translate }}</th><th class="n">{{ 'ACHATS.QUANTITE' | translate }}</th><th class="n">{{ 'ACHATS.PRIX' | translate }}</th><th class="n">{{ 'ACHATS.TOTAL' | translate }}</th></tr></thead>
            <tbody>
              @for (l of c.lignes; track l.id) {
                <tr><td>{{ l.produit }}</td><td class="n">{{ l.quantiteCommandee }}</td><td class="n">{{ l.prixUnitaireGnf | number }}</td><td class="n">{{ l.quantiteCommandee * l.prixUnitaireGnf | number }}</td></tr>
              }
            </tbody>
            <tfoot><tr><td colspan="3">{{ 'ACHATS.TOTAL' | translate }}</td><td class="n">{{ c.montantGnf | number }} GNF</td></tr></tfoot>
          </table>
          @if (c.note) { <p>{{ c.note }}</p> }
          <footer>{{ 'ACHATS.SIGNATURE' | translate }} : {{ c.creePar.prenom }} {{ c.creePar.nom }}</footer>
        </article>
      }
      @if (bonRetour(); as r) {
        <article class="bb-bon__feuille">
          <header>
            <h1>{{ 'ACHATS.BON_RETOUR' | translate }} {{ r.numero }}</h1>
            <p><strong>{{ r.nomStructure }}</strong></p>
            <p>{{ 'ACHATS.FOURNISSEUR' | translate }} : {{ r.fournisseur.nom }}</p>
            <p>{{ r.creeLe | date:'dd/MM/yyyy' }}</p>
          </header>
          <table>
            <thead><tr><th>{{ 'ACHATS.PRODUIT' | translate }}</th><th>{{ 'ACHATS.LOT' | translate }}</th><th class="n">{{ 'ACHATS.QUANTITE' | translate }}</th><th class="n">{{ 'ACHATS.VALEUR' | translate }}</th></tr></thead>
            <tbody><tr><td>{{ r.produit }}</td><td>{{ r.numeroLot }}</td><td class="n">{{ r.quantite }}</td><td class="n">{{ r.valeurGnf | number }} GNF</td></tr></tbody>
          </table>
          <p>{{ 'ACHATS.MOTIF' | translate }} : {{ r.motif }}</p>
          <footer>{{ 'ACHATS.SIGNATURE' | translate }} : {{ r.creePar.prenom }} {{ r.creePar.nom }}</footer>
        </article>
      }
    </div>
  `,
  styles: [`
    .bb-bon { max-width: 46rem; margin: 0 auto; padding: 1rem; }
    .bb-bon__actions { display: flex; justify-content: space-between; margin-bottom: 1rem; }
    .bb-bon__actions button { padding: .4rem .85rem; border-radius: 6px; border: 1px solid #c8c8c8; background: #fff; cursor: pointer; font: inherit; }
    .bb-bon__feuille { border: 1px solid #ddd; padding: 1.25rem; background: #fff; }
    .bb-bon__feuille h1 { font-size: 1.2rem; margin: 0 0 .5rem; }
    .bb-bon__feuille header p { margin: .1rem 0; }
    table { width: 100%; border-collapse: collapse; margin: 1rem 0; font-size: .9rem; }
    th, td { padding: .3rem; border-bottom: 1px solid #e5e5e5; text-align: left; }
    .n { text-align: right; font-variant-numeric: tabular-nums; }
    tfoot td { font-weight: 700; border-bottom: 0; }
    footer { margin-top: 2rem; font-size: .875rem; }
    @media print { .no-print { display: none; } .bb-bon__feuille { border: 0; } }
  `],
})
export class BonAchatComponent implements OnInit {
  private readonly pharma = inject(PharmacienService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly commande = signal<CommandeFournisseurView | null>(null);
  readonly bonRetour = signal<RetourFournisseurView | null>(null);
  readonly erreur = signal('');

  ngOnInit(): void {
    const type = this.route.snapshot.paramMap.get('type');
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    const echec = (e: { error?: { message?: string } }) => this.erreur.set(e?.error?.message ?? 'Erreur');
    if (type === 'retour') this.pharma.retourFournisseur(id).subscribe({ next: (r) => this.bonRetour.set(r.data ?? null), error: echec });
    else this.pharma.commandeFournisseur(id).subscribe({ next: (r) => this.commande.set(r.data ?? null), error: echec });
  }

  retour(): void {
    void this.router.navigate(['/pharmacien/achats']);
  }

  imprimer(): void {
    window.print();
  }
}
