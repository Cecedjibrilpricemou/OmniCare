// PH3 (2026-12-26) : les especes entrees ou sorties de la caisse hors des
// ventes. Une sortie faite par un autre que le titulaire attend son accord.
import { Component, OnChanges, computed, inject, input, output, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import type { MouvementCaisseView, NatureMouvementCaisse, SensMouvementCaisse } from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../../shared/services/i18n.service';

/** Les natures possibles pour un sens. */
export function naturesPour(sens: SensMouvementCaisse): NatureMouvementCaisse[] {
  return sens === 'ENTREE' ? ['APPORT_MONNAIE', 'AUTRE'] : ['VERSEMENT_BANQUE', 'PETITE_DEPENSE', 'AUTRE'];
}

@Component({
  selector: 'app-mouvements-caisse',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, TranslatePipe],
  template: `
    <section class="bb-mvt" aria-labelledby="mvt-titre">
      <h2 id="mvt-titre" class="bb-mvt__titre">{{ 'PHARMACIEN.MOUVEMENT.TITRE' | translate }}</h2>
      @if (mouvements().length) {
        <ul class="bb-mvt__liste">
          @for (m of mouvements(); track m.id) {
            <li class="bb-mvt__ligne" [attr.data-statut]="m.statut">
              <span>{{ m.creeLe | date:'HH:mm' }}</span>
              <span>{{ ('PHARMACIEN.MOUVEMENT.NATURE.' + m.nature) | translate }}</span>
              <strong>{{ m.sens === 'SORTIE' ? '−' : '+' }}{{ m.montantGnf | number }} GNF</strong>
              <span class="bb-mvt__motif">{{ m.motif }}</span>
              <span class="bb-mvt__statut">{{ ('PHARMACIEN.MOUVEMENT.STATUT.' + m.statut) | translate }}</span>
            </li>
          }
        </ul>
      }
      @if (ouverte()) {
        <form class="bb-mvt__form" (ngSubmit)="enregistrer()">
          <label>{{ 'PHARMACIEN.MOUVEMENT.SENS' | translate }}
            <select name="sens" [ngModel]="sens()" (ngModelChange)="changerSens($event)">
              <option value="ENTREE">{{ 'PHARMACIEN.MOUVEMENT.ENTREE' | translate }}</option>
              <option value="SORTIE">{{ 'PHARMACIEN.MOUVEMENT.SORTIE' | translate }}</option>
            </select>
          </label>
          <label>{{ 'PHARMACIEN.MOUVEMENT.NATURE_LIBELLE' | translate }}
            <select name="nature" [ngModel]="nature()" (ngModelChange)="nature.set($event)">
              @for (n of natures(); track n) {
                <option [value]="n">{{ ('PHARMACIEN.MOUVEMENT.NATURE.' + n) | translate }}</option>
              }
            </select>
          </label>
          <label>{{ 'PHARMACIEN.MOUVEMENT.MONTANT' | translate }} (GNF)
            <input name="montant" type="number" min="1" step="1" [ngModel]="montant()" (ngModelChange)="montant.set($event)" />
          </label>
          <label class="bb-mvt__large">{{ 'PHARMACIEN.MOUVEMENT.MOTIF' | translate }}
            <input name="motif" type="text" maxlength="300" [ngModel]="motif()" (ngModelChange)="motif.set($event)" />
          </label>
          <button type="submit" class="bb-mvt__bouton" [disabled]="!valide() || envoi()">
            {{ (envoi() ? 'COMMON.LOADING' : 'PHARMACIEN.MOUVEMENT.ENREGISTRER') | translate }}
          </button>
          @if (sens() === 'SORTIE' && !titulaire()) {
            <p class="bb-mvt__aide">{{ 'PHARMACIEN.MOUVEMENT.AIDE_ACCORD' | translate }}</p>
          }
        </form>
      }
    </section>
  `,
  styles: [`
    .bb-mvt { display: grid; gap: .75rem; }
    .bb-mvt__titre { font-size: 1rem; margin: 0; }
    .bb-mvt__liste { list-style: none; margin: 0; padding: 0; display: grid; gap: .25rem; }
    .bb-mvt__ligne { display: grid; grid-template-columns: 3.5rem 9rem 8rem 1fr auto; gap: .5rem; align-items: baseline; font-size: .875rem; }
    .bb-mvt__ligne[data-statut='EN_ATTENTE'] .bb-mvt__statut { color: #9a5b00; font-weight: 600; }
    .bb-mvt__ligne[data-statut='REFUSE'] { opacity: .6; text-decoration: line-through; }
    .bb-mvt__motif { color: #555; }
    .bb-mvt__form { display: flex; flex-wrap: wrap; gap: .75rem; align-items: flex-end; }
    .bb-mvt__form label { display: grid; gap: .25rem; font-size: .8125rem; }
    .bb-mvt__large { flex: 1 1 14rem; }
    .bb-mvt__form input, .bb-mvt__form select { padding: .4rem .5rem; border: 1px solid #c8c8c8; border-radius: 6px; font: inherit; }
    .bb-mvt__bouton { padding: .45rem .9rem; border-radius: 6px; border: 1px solid currentColor; background: none; cursor: pointer; }
    .bb-mvt__bouton:disabled { opacity: .5; cursor: default; }
    .bb-mvt__aide { flex-basis: 100%; margin: 0; font-size: .8125rem; color: #555; }
    @media (max-width: 640px) { .bb-mvt__ligne { grid-template-columns: 1fr 1fr; } }
  `],
})
export class MouvementsCaisseComponent implements OnChanges {
  private readonly pharma = inject(PharmacienService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly idSession = input.required<string>();
  readonly ouverte = input(true);
  readonly titulaire = input(false);
  /** Apres un mouvement : la caisse recharge sa session. */
  readonly change = output<void>();

  readonly mouvements = signal<MouvementCaisseView[]>([]);
  readonly sens = signal<SensMouvementCaisse>('ENTREE');
  readonly nature = signal<NatureMouvementCaisse>('APPORT_MONNAIE');
  readonly montant = signal<number | null>(null);
  readonly motif = signal('');
  readonly envoi = signal(false);
  readonly natures = computed(() => naturesPour(this.sens()));
  readonly valide = computed(() => {
    const m = Number(this.montant());
    return Number.isInteger(m) && m > 0 && this.motif().trim().length >= 5;
  });

  ngOnChanges(): void {
    this.charger();
  }

  charger(): void {
    this.pharma.mouvementsCaisse(this.idSession()).subscribe({
      next: (r) => this.mouvements.set(r.data ?? []),
      error: () => this.mouvements.set([]),
    });
  }

  changerSens(sens: SensMouvementCaisse): void {
    this.sens.set(sens);
    this.nature.set(naturesPour(sens)[0]!);
  }

  enregistrer(): void {
    if (!this.valide() || this.envoi()) return;
    this.envoi.set(true);
    this.pharma.ajouterMouvementCaisse(this.idSession(), {
      sens: this.sens(), nature: this.nature(), montantGnf: Number(this.montant()), motif: this.motif().trim(),
    }).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.montant.set(null);
        this.motif.set('');
        this.toastr.success(this.i18n.t(r.data?.statut === 'EN_ATTENTE' ? 'PHARMACIEN.MOUVEMENT.EN_ATTENTE_ACCORD' : 'PHARMACIEN.MOUVEMENT.ENREGISTRE'));
        this.charger();
        this.change.emit();
      },
      error: (e: { error?: { message?: string } }) => {
        this.envoi.set(false);
        this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR'));
      },
    });
  }
}
