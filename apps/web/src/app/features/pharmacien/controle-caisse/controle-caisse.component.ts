// PH3 (2026-12-26) : le controle du soir du titulaire. Les caisses encore
// ouvertes, les ecarts du jour, les ventes annulees et leur motif, les
// sorties d'especes qui attendent son accord.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import type { ControleSoirView, MouvementCaisseView } from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

@Component({
  selector: 'app-controle-caisse',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, RouterLink, TranslatePipe],
  template: `
    <div class="bb-ctl">
      <header class="bb-ctl__entete">
        <h1>{{ 'PHARMACIEN.CONTROLE.TITRE' | translate }}</h1>
        <label>{{ 'PHARMACIEN.CONTROLE.JOUR' | translate }}
          <input type="date" name="jour" [ngModel]="jour()" (ngModelChange)="changerJour($event)" />
        </label>
      </header>
      @if (c(); as c) {
        <section>
          <h2>{{ 'PHARMACIEN.CONTROLE.SORTIES' | translate }} ({{ c.sortiesEnAttente.length }})</h2>
          @for (m of c.sortiesEnAttente; track m.id) {
            <div class="bb-ctl__ligne" data-role="sortie">
              <span>{{ m.auteur.prenom }} {{ m.auteur.nom }} · {{ m.creeLe | date:'HH:mm' }}</span>
              <span>{{ ('PHARMACIEN.MOUVEMENT.NATURE.' + m.nature) | translate }} : {{ m.motif }}</span>
              <strong>{{ m.montantGnf | number }} GNF</strong>
              <span class="bb-ctl__boutons">
                <button type="button" (click)="decider(m, true)" [disabled]="envoi()">{{ 'PHARMACIEN.CONTROLE.ACCEPTER' | translate }}</button>
                <input type="text" maxlength="300" [placeholder]="'PHARMACIEN.CONTROLE.MOTIF_REFUS' | translate"
                       [ngModel]="motifs()[m.id] ?? ''" (ngModelChange)="ecrireMotif(m.id, $event)" />
                <button type="button" (click)="decider(m, false)" [disabled]="envoi() || (motifs()[m.id] ?? '').trim().length < 5">{{ 'PHARMACIEN.CONTROLE.REFUSER' | translate }}</button>
              </span>
            </div>
          } @empty { <p class="bb-ctl__vide">{{ 'PHARMACIEN.CONTROLE.RIEN' | translate }}</p> }
        </section>
        <section>
          <h2>{{ 'PHARMACIEN.CONTROLE.OUVERTES' | translate }} ({{ c.caissesOuvertes.length }})</h2>
          @for (s of c.caissesOuvertes; track s.id) {
            <div class="bb-ctl__ligne"><span>{{ s.utilisateur.prenom }} {{ s.utilisateur.nom }}</span><span>{{ s.ouverteLe | date:'dd/MM HH:mm' }}</span><strong>{{ s.montantTheoriqueGnf | number }} GNF</strong></div>
          } @empty { <p class="bb-ctl__vide">{{ 'PHARMACIEN.CONTROLE.RIEN' | translate }}</p> }
        </section>
        <section>
          <h2>{{ 'PHARMACIEN.CONTROLE.ECARTS' | translate }} ({{ c.caissesAvecEcart.length }})</h2>
          @for (s of c.caissesAvecEcart; track s.id) {
            <div class="bb-ctl__ligne"><span>{{ s.utilisateur.prenom }} {{ s.utilisateur.nom }}</span><span>{{ s.motifEcart }}</span><strong class="bb-ctl__ecart">{{ s.ecartGnf | number }} GNF</strong><a [routerLink]="['/pharmacien/caisse/z', s.id]">{{ 'PHARMACIEN.Z.VOIR' | translate }}</a></div>
          } @empty { <p class="bb-ctl__vide">{{ 'PHARMACIEN.CONTROLE.RIEN' | translate }}</p> }
        </section>
        <section>
          <h2>{{ 'PHARMACIEN.Z.ANNULEES' | translate }} ({{ c.ventesAnnulees.length }})</h2>
          @for (v of c.ventesAnnulees; track v.id) {
            <div class="bb-ctl__ligne"><span>{{ v.numero }} · {{ v.annuleeLe | date:'HH:mm' }}</span><span>{{ v.motifAnnulation }}</span><span>{{ v.annuleePar?.prenom }} {{ v.annuleePar?.nom }}</span><strong>{{ v.montantNetGnf | number }} GNF</strong></div>
          } @empty { <p class="bb-ctl__vide">{{ 'PHARMACIEN.CONTROLE.RIEN' | translate }}</p> }
        </section>
        <section class="bb-ctl__resume">
          <p>{{ 'PHARMACIEN.CONTROLE.VENTES_ATTENTE' | translate }} : <strong>{{ c.ventesEnAttente }}</strong></p>
          <p>{{ 'PHARMACIEN.CONTROLE.REMBOURSEMENTS' | translate }} : <strong>{{ c.remboursements.nombre }}</strong> · {{ c.remboursements.montantGnf | number }} GNF</p>
        </section>
      } @else {
        <p>{{ 'COMMON.LOADING' | translate }}</p>
      }
    </div>
  `,
  styles: [`
    .bb-ctl { display: grid; gap: 1.25rem; padding: 1rem; max-width: 60rem; }
    .bb-ctl__entete { display: flex; justify-content: space-between; align-items: flex-end; flex-wrap: wrap; gap: 1rem; }
    .bb-ctl__entete h1 { margin: 0; font-size: 1.35rem; }
    .bb-ctl__entete label { display: grid; gap: .25rem; font-size: .8125rem; }
    .bb-ctl h2 { font-size: 1rem; margin: 0 0 .5rem; }
    .bb-ctl__ligne { display: flex; flex-wrap: wrap; gap: .5rem 1rem; align-items: center; padding: .5rem 0; border-bottom: 1px solid #eee; }
    .bb-ctl__ligne strong { margin-left: auto; font-variant-numeric: tabular-nums; }
    .bb-ctl__ecart { color: #b00020; }
    .bb-ctl__boutons { display: flex; gap: .5rem; flex-basis: 100%; }
    .bb-ctl__boutons input { flex: 1; padding: .35rem .5rem; border: 1px solid #c8c8c8; border-radius: 6px; }
    .bb-ctl__vide { color: #666; margin: 0; }
    .bb-ctl__resume p { margin: .25rem 0; }
    input, button { font: inherit; }
  `],
})
export class ControleCaisseComponent implements OnInit {
  private readonly pharma = inject(PharmacienService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);
  readonly c = signal<ControleSoirView | null>(null);
  readonly jour = signal(new Date().toISOString().slice(0, 10));
  readonly motifs = signal<Record<string, string>>({});
  readonly envoi = signal(false);

  ngOnInit(): void {
    this.charger();
  }

  ecrireMotif(id: string, motif: string): void {
    this.motifs.set({ ...this.motifs(), [id]: motif });
  }

  changerJour(jour: string): void {
    this.jour.set(jour);
    this.charger();
  }

  charger(): void {
    this.pharma.controleCaisse(this.jour()).subscribe({
      next: (r) => this.c.set(r.data ?? null),
      error: () => this.toastr.error(this.i18n.t('COMMON.ERROR')),
    });
  }

  decider(m: MouvementCaisseView, accepter: boolean): void {
    if (this.envoi()) return;
    const motifRefus = (this.motifs()[m.id] ?? '').trim();
    this.envoi.set(true);
    this.pharma.deciderMouvementCaisse(m.id, accepter ? { accepter } : { accepter, motifRefus }).subscribe({
      next: () => {
        this.envoi.set(false);
        this.toastr.success(this.i18n.t(accepter ? 'PHARMACIEN.CONTROLE.ACCEPTEE' : 'PHARMACIEN.CONTROLE.REFUSEE'));
        this.charger();
      },
      error: (e: { error?: { message?: string } }) => {
        this.envoi.set(false);
        this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR'));
      },
    });
  }
}
