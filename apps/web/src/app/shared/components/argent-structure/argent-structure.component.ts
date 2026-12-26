// R1 / R2 (2026-12-26) : l'argent que la plateforme recoit pour la structure.
// Le numero Mobile Money qui recoit les reversements (mot de passe, 48 h,
// e-mail d'alerte) et les releves : le mois en cours, puis les mois arretes.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import type { CompteReversementView, MesRelevesView, ReleveMensuelView } from '@baobaoheath/shared-types';
import { ArgentService } from '../../../core/services/argent.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { I18nService } from '../../services/i18n.service';
import { ReleveMensuelComponent } from './releve-mensuel.component';

@Component({
  selector: 'app-argent-structure',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, TranslatePipe, ReleveMensuelComponent],
  template: `
    <div class="bb-argent">
      <h1>{{ 'ARGENT.TITRE' | translate }}</h1>

      <section class="bb-argent__bloc" aria-labelledby="argent-compte">
        <h2 id="argent-compte">{{ 'ARGENT.COMPTE' | translate }}</h2>
        @if (compte(); as c) {
          <p>
            @if (c.numero) { {{ ('PAIEMENT.MODE.' + c.operateur) | translate }} · <strong>{{ c.numero }}</strong> }
            @else { {{ 'ARGENT.AUCUN_NUMERO' | translate }} }
          </p>
          @if (c.enAttente; as a) {
            <p class="bb-argent__attente" role="status" data-role="en-attente">
              {{ 'ARGENT.EN_ATTENTE' | translate: { numero: a.numero, date: (a.applicableLe | date:'dd/MM/yyyy HH:mm':'UTC') ?? '' } }}
            </p>
          }
        }
        @if (formulaire()) {
          <form class="bb-argent__form" (ngSubmit)="changer()">
            <label>{{ 'ARGENT.OPERATEUR' | translate }}
              <select name="operateur" [ngModel]="operateur()" (ngModelChange)="operateur.set($event)">
                <option value="ORANGE_MONEY">{{ 'PAIEMENT.MODE.ORANGE_MONEY' | translate }}</option>
                <option value="MTN_MOMO">{{ 'PAIEMENT.MODE.MTN_MOMO' | translate }}</option>
              </select>
            </label>
            <label>{{ 'ARGENT.NUMERO' | translate }}
              <input name="numero" type="tel" inputmode="numeric" maxlength="20" autocomplete="off" [ngModel]="numero()" (ngModelChange)="numero.set($event)" />
            </label>
            <label>{{ 'ARGENT.MOT_DE_PASSE' | translate }}
              <input name="motDePasse" type="password" autocomplete="current-password" [ngModel]="motDePasse()" (ngModelChange)="motDePasse.set($event)" />
            </label>
            <p class="bb-argent__aide">{{ 'ARGENT.AIDE_48H' | translate }}</p>
            <div class="bb-argent__actions">
              <button type="button" (click)="formulaire.set(false)">{{ 'COMMON.CANCEL' | translate }}</button>
              <button type="submit" class="bb-argent__principal" [disabled]="envoi() || !numero().trim() || !motDePasse()">{{ 'ARGENT.ENREGISTRER' | translate }}</button>
            </div>
          </form>
        } @else {
          <button type="button" class="bb-argent__principal" data-action="changer" (click)="formulaire.set(true)">{{ 'ARGENT.CHANGER' | translate }}</button>
        }
      </section>

      <section class="bb-argent__bloc">
        <h2>{{ 'ARGENT.RELEVES' | translate }}</h2>
        @if (releves(); as r) {
          <div class="bb-argent__mois">
            <button type="button" [class.actif]="!choisi()" (click)="voir(null)">{{ 'ARGENT.MOIS_EN_COURS' | translate }}</button>
            @for (a of r.arretes; track a.mois) {
              <button type="button" [class.actif]="choisi()?.mois === a.mois" (click)="voir(a.mois)">{{ a.mois }} · {{ a.aReverserGnf | number }} GNF</button>
            }
          </div>
          <app-releve-mensuel [releve]="choisi() ?? r.courant" />
        } @else {
          <p>{{ 'COMMON.LOADING' | translate }}</p>
        }
      </section>
    </div>
  `,
  styles: [`
    .bb-argent { display: grid; gap: 1.25rem; padding: 1rem; max-width: 56rem; }
    .bb-argent h1 { margin: 0; font-size: 1.35rem; }
    .bb-argent__bloc { display: grid; gap: .6rem; }
    .bb-argent__bloc h2 { font-size: 1rem; margin: 0; }
    .bb-argent__bloc p { margin: 0; }
    .bb-argent__attente { padding: .5rem .75rem; border-left: 3px solid #b26b00; background: #fff6e5; }
    .bb-argent__form { display: flex; flex-wrap: wrap; gap: .75rem; align-items: flex-end; }
    .bb-argent__form label { display: grid; gap: .25rem; font-size: .8125rem; }
    .bb-argent__form input, .bb-argent__form select { padding: .4rem .5rem; border: 1px solid #c8c8c8; border-radius: 6px; font: inherit; }
    .bb-argent__aide { flex-basis: 100%; font-size: .8125rem; color: #555; }
    .bb-argent__actions { display: flex; gap: .5rem; }
    .bb-argent button { padding: .4rem .85rem; border-radius: 6px; border: 1px solid #c8c8c8; background: #fff; cursor: pointer; font: inherit; }
    .bb-argent__principal { background: #1f4d3a !important; border-color: #1f4d3a !important; color: #fff; justify-self: start; }
    .bb-argent button:disabled { opacity: .5; cursor: default; }
    .bb-argent__mois { display: flex; flex-wrap: wrap; gap: .35rem; }
    .bb-argent__mois button.actif { background: #1f4d3a; border-color: #1f4d3a; color: #fff; }
  `],
})
export class ArgentStructureComponent implements OnInit {
  private readonly argent = inject(ArgentService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly compte = signal<CompteReversementView | null>(null);
  readonly releves = signal<MesRelevesView | null>(null);
  readonly choisi = signal<ReleveMensuelView | null>(null);
  readonly formulaire = signal(false);
  readonly operateur = signal<'ORANGE_MONEY' | 'MTN_MOMO'>('ORANGE_MONEY');
  readonly numero = signal('');
  readonly motDePasse = signal('');
  readonly envoi = signal(false);

  ngOnInit(): void {
    this.argent.compte().subscribe({ next: (r) => this.compte.set(r.data ?? null), error: () => this.compte.set(null) });
    this.argent.releves().subscribe({ next: (r) => this.releves.set(r.data ?? null), error: () => this.releves.set(null) });
  }

  voir(mois: string | null): void {
    if (!mois) { this.choisi.set(null); return; }
    this.argent.releve(mois).subscribe({ next: (r) => this.choisi.set(r.data ?? null), error: (e) => this.erreur(e) });
  }

  changer(): void {
    if (this.envoi() || !this.numero().trim() || !this.motDePasse()) return;
    this.envoi.set(true);
    this.argent.changerCompte({ operateur: this.operateur(), numero: this.numero().trim(), motDePasse: this.motDePasse() }).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.motDePasse.set('');
        this.numero.set('');
        this.formulaire.set(false);
        this.compte.set(r.data ?? null);
        this.toastr.success(this.i18n.t('ARGENT.NUMERO_ENREGISTRE'));
      },
      error: (e) => { this.motDePasse.set(''); this.erreur(e); },
    });
  }

  private erreur(e: { error?: { message?: string } }): void {
    this.envoi.set(false);
    this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR'));
  }
}
