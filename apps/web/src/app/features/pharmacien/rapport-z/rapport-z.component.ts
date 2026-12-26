// PH3 (2026-12-26) : le rapport Z d'une caisse cloturee, a imprimer.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { RapportZView } from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-rapport-z',
  standalone: true,
  imports: [DatePipe, DecimalPipe, RouterLink, TranslatePipe],
  template: `
    <div class="bb-z">
      <div class="bb-z__actions no-print">
        <a routerLink="/pharmacien/caisse">{{ 'PHARMACIEN.Z.RETOUR' | translate }}</a>
        @if (z()) { <button type="button" (click)="imprimer()">{{ 'PHARMACIEN.Z.IMPRIMER' | translate }}</button> }
      </div>
      @if (erreur()) {
        <p role="alert">{{ erreur() }}</p>
      } @else if (z(); as z) {
        <article class="bb-z__feuille">
          <header>
            <h1>{{ 'PHARMACIEN.Z.TITRE' | translate }}</h1>
            <p>{{ z.nomStructure }}</p>
            <p>{{ z.session.utilisateur.prenom }} {{ z.session.utilisateur.nom }}</p>
            <p>{{ z.session.ouverteLe | date:'dd/MM/yyyy HH:mm' }} – {{ z.session.clotureeLe | date:'dd/MM/yyyy HH:mm' }}</p>
          </header>
          <dl class="bb-z__chiffres">
            <dt>{{ 'PHARMACIEN.Z.VENDU' | translate }}</dt><dd>{{ z.chiffreAffairesGnf | number }} GNF</dd>
            @if (z.partAssureurGnf) { <dt>{{ 'PHARMACIEN.Z.PART_ASSUREUR' | translate }}</dt><dd>{{ z.partAssureurGnf | number }} GNF</dd> }
            @for (e of z.encaissementsParMode; track e.modePaiement) {
              <dt>{{ 'PHARMACIEN.Z.ENCAISSE' | translate }} · {{ ('PAIEMENT.MODE.' + e.modePaiement) | translate }} ({{ e.nombre }})</dt><dd>{{ e.montantGnf | number }} GNF</dd>
            }
            @if (z.montantRembourseGnf) { <dt>{{ 'PHARMACIEN.Z.RENDU' | translate }}</dt><dd>−{{ z.montantRembourseGnf | number }} GNF</dd> }
            <dt>{{ 'PHARMACIEN.CAISSE.FOND_OUVERTURE' | translate }}</dt><dd>{{ z.session.montantOuvertureGnf | number }} GNF</dd>
            @if (z.session.montantEntreesGnf) { <dt>{{ 'PHARMACIEN.Z.ENTREES' | translate }}</dt><dd>+{{ z.session.montantEntreesGnf | number }} GNF</dd> }
            @if (z.session.montantSortiesGnf) { <dt>{{ 'PHARMACIEN.Z.SORTIES' | translate }}</dt><dd>−{{ z.session.montantSortiesGnf | number }} GNF</dd> }
            <dt class="bb-z__fort">{{ 'PHARMACIEN.Z.ATTENDU' | translate }}</dt><dd class="bb-z__fort">{{ z.session.montantTheoriqueGnf | number }} GNF</dd>
            <dt class="bb-z__fort">{{ 'PHARMACIEN.Z.COMPTE' | translate }}</dt><dd class="bb-z__fort">{{ z.session.montantCompteGnf | number }} GNF</dd>
            <dt class="bb-z__fort">{{ 'PHARMACIEN.Z.ECART' | translate }}</dt><dd class="bb-z__fort" [class.bb-z__ecart]="z.session.ecartGnf">{{ z.session.ecartGnf | number }} GNF</dd>
            @if (z.session.motifEcart) { <dt>{{ 'PHARMACIEN.CAISSE.MOTIF_ECART' | translate }}</dt><dd>{{ z.session.motifEcart }}</dd> }
            <dt>{{ 'PHARMACIEN.CAISSE.VENTES_PAYEES' | translate }}</dt><dd>{{ z.session.nombreVentesPayees }}</dd>
            <dt>{{ 'PHARMACIEN.CAISSE.VENTES_ANNULEES' | translate }}</dt><dd>{{ z.session.nombreVentesAnnulees }}</dd>
          </dl>
          @if (z.mouvements.length) {
            <h2>{{ 'PHARMACIEN.MOUVEMENT.TITRE' | translate }}</h2>
            <table>
              @for (m of z.mouvements; track m.id) {
                <tr><td>{{ m.creeLe | date:'HH:mm' }}</td><td>{{ ('PHARMACIEN.MOUVEMENT.NATURE.' + m.nature) | translate }}</td><td>{{ m.motif }}</td><td>{{ ('PHARMACIEN.MOUVEMENT.STATUT.' + m.statut) | translate }}</td><td class="bb-z__num">{{ m.sens === 'SORTIE' ? '−' : '+' }}{{ m.montantGnf | number }}</td></tr>
              }
            </table>
          }
          @if (z.ventesAnnulees.length) {
            <h2>{{ 'PHARMACIEN.Z.ANNULEES' | translate }}</h2>
            <table>
              @for (v of z.ventesAnnulees; track v.id) {
                <tr><td>{{ v.numero }}</td><td>{{ v.motifAnnulation }}</td><td>{{ v.annuleePar?.prenom }} {{ v.annuleePar?.nom }}</td><td class="bb-z__num">{{ v.montantNetGnf | number }}</td></tr>
              }
            </table>
          }
          <footer>{{ 'PHARMACIEN.Z.EDITE' | translate }} {{ z.edite | date:'dd/MM/yyyy HH:mm' }}</footer>
        </article>
      } @else {
        <p>{{ 'COMMON.LOADING' | translate }}</p>
      }
    </div>
  `,
  styles: [`
    .bb-z { max-width: 40rem; margin: 0 auto; padding: 1rem; }
    .bb-z__actions { display: flex; justify-content: space-between; margin-bottom: 1rem; }
    .bb-z__feuille { border: 1px solid #ddd; padding: 1.25rem; background: #fff; }
    .bb-z__feuille header { text-align: center; }
    .bb-z__feuille header h1 { font-size: 1.25rem; margin: 0 0 .25rem; }
    .bb-z__feuille header p { margin: 0; }
    .bb-z__chiffres { display: grid; grid-template-columns: 1fr auto; gap: .3rem 1rem; margin: 1rem 0; }
    .bb-z__chiffres dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
    .bb-z__fort { font-weight: 700; }
    .bb-z__ecart { color: #b00020; }
    .bb-z h2 { font-size: 1rem; margin: 1rem 0 .5rem; }
    .bb-z table { width: 100%; border-collapse: collapse; font-size: .875rem; }
    .bb-z td { padding: .2rem .3rem; border-bottom: 1px solid #eee; }
    .bb-z__num { text-align: right; font-variant-numeric: tabular-nums; }
    .bb-z footer { margin-top: 1rem; font-size: .75rem; color: #555; text-align: center; }
    @media print { .no-print { display: none; } .bb-z__feuille { border: 0; } }
  `],
})
export class RapportZComponent implements OnInit {
  private readonly pharma = inject(PharmacienService);
  private readonly route = inject(ActivatedRoute);
  readonly z = signal<RapportZView | null>(null);
  readonly erreur = signal('');

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.pharma.rapportZ(id).subscribe({
      next: (r) => this.z.set(r.data ?? null),
      error: (e: { error?: { message?: string } }) => this.erreur.set(e?.error?.message ?? 'Erreur'),
    });
  }

  imprimer(): void {
    window.print();
  }
}
