// features/laboratoire/demande-detail/confier-dialog.component.ts
// Lot O1 (2026-12-05) : confier une demande a un laborantin.
//
// Le responsable ou l'accueil choisit un laborantin de la structure ; chacun
// est montre avec ce qu'il a deja en cours, pour ne pas charger toujours le
// meme. Si la demande quitte un autre laborantin, le motif est obligatoire :
// l'ancien le lira, et la fiche le garde.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { DemandeAnalyseView, LaborantinView } from '@baobaoheath/shared-types';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';

export interface ConfierDialogData {
  idDemande: string;
  numero: string;
  /** Le laborantin actuel, s'il y en a un : le changer demande un motif. */
  actuel: { id: string; prenom: string; nom: string } | null;
}

export const MOTIF_CHANGEMENT_MIN = 3;

@Component({
  selector: 'app-confier-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, TranslatePipe, AvatarComponent],
  template: `
    <h2 mat-dialog-title class="bb-confier__titre">
      <i class="pi pi-user-plus" aria-hidden="true"></i>
      {{ (data.actuel ? 'LABO.CONFIER.TITRE_CHANGER' : 'LABO.CONFIER.TITRE') | translate: { numero: data.numero } }}
    </h2>
    <mat-dialog-content class="bb-confier">
      @if (data.actuel) {
        <p class="bb-confier__aide">{{ 'LABO.CONFIER.ACTUEL' | translate: { nom: data.actuel.prenom + ' ' + data.actuel.nom } }}</p>
      } @else {
        <p class="bb-confier__aide">{{ 'LABO.CONFIER.AIDE' | translate }}</p>
      }

      @if (chargement()) {
        <div class="bb-skeleton" style="height:120px;border-radius:12px"></div>
      } @else if (choix().length === 0) {
        <p class="bb-confier__vide" data-role="aucun">{{ 'LABO.CONFIER.AUCUN' | translate }}</p>
      } @else {
        <ul class="bb-confier__liste" role="radiogroup" [attr.aria-label]="'LABO.CONFIER.LISTE' | translate">
          @for (l of choix(); track l.id) {
            <li>
              <button type="button" role="radio" class="bb-confier__laborantin" [class.bb-confier__laborantin--choisi]="choisi() === l.id"
                      [attr.aria-checked]="choisi() === l.id" [attr.data-laborantin]="l.id" (click)="choisi.set(l.id)">
                <app-avatar class="bb-confier__photo" [photoUrl]="l.photoUrl" [initiales]="(l.prenom.charAt(0) + l.nom.charAt(0)).toUpperCase()" />
                <span class="bb-confier__nom">{{ l.prenom }} {{ l.nom }}</span>
                <span class="bb-confier__charge">{{ 'LABO.CONFIER.EN_COURS' | translate: { n: l.enCours } }}</span>
                @if (choisi() === l.id) { <i class="pi pi-check-circle" aria-hidden="true"></i> }
              </button>
            </li>
          }
        </ul>
      }

      @if (data.actuel) {
        <label class="form-label" for="confier-motif">{{ 'LABO.CONFIER.MOTIF' | translate }} *</label>
        <mat-form-field appearance="outline" subscriptSizing="dynamic" class="bb-field-full">
          <textarea matInput id="confier-motif" rows="2" maxlength="500" [ngModel]="motif()" (ngModelChange)="motif.set($event)"
                    [placeholder]="'LABO.CONFIER.MOTIF_EXEMPLE' | translate"></textarea>
        </mat-form-field>
      }

      @if (erreur()) { <p class="bb-error-text" role="alert">{{ erreur() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" (click)="ref.close()">{{ 'COMMON.CANCEL' | translate }}</button>
      <button matButton="filled" type="button" data-action="confirmer" [disabled]="!pret() || enCours()" (click)="confier()">
        <i [class]="enCours() ? 'pi pi-spinner pi-spin' : 'pi pi-check'" aria-hidden="true"></i>
        {{ 'LABO.CONFIER.CONFIRMER' | translate: { nom: nomChoisi() } }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    .bb-confier { display: grid; gap: 8px; min-width: min(480px, 82vw); }
    .bb-confier__titre { display: flex; align-items: center; gap: 8px; }
    .bb-confier__aide { margin: 0 0 4px; color: var(--bb-text-secondary); }
    .bb-confier__vide { margin: 0; padding: 12px; border-radius: 12px; background: var(--bb-surface-1); color: var(--bb-text-secondary); }
    .bb-confier__liste { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: 320px; overflow-y: auto; }
    .bb-confier__laborantin {
      display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px;
      border: 1px solid var(--bb-border-light); border-radius: 12px; background: var(--bb-surface-card);
      color: var(--bb-text-primary); font: inherit; text-align: left; cursor: pointer;
      &:hover { background: var(--bb-surface-1); }
      &:focus-visible { outline: 2px solid var(--bb-primary); outline-offset: 2px; }
      .pi-check-circle { color: var(--bb-primary); }
    }
    .bb-confier__laborantin--choisi { border-color: var(--bb-primary); box-shadow: inset 0 0 0 1px var(--bb-primary); }
    .bb-confier__photo { width: 34px; height: 34px; flex: 0 0 auto; }
    .bb-confier__nom { font-weight: 700; flex: 1; }
    .bb-confier__charge { font-size: 12.5px; color: var(--bb-text-secondary); }
  `],
})
export class ConfierDialogComponent implements OnInit {
  readonly data = inject<ConfierDialogData>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef<ConfierDialogComponent, DemandeAnalyseView | undefined>);
  private readonly labo = inject(LaboratoireService);

  readonly laborantins = signal<LaborantinView[]>([]);
  /** Le laborantin actuel n'est pas propose : on ne confie pas a qui l'a deja. */
  readonly choix = computed(() => this.laborantins().filter((l) => l.id !== this.data.actuel?.id));
  readonly chargement = signal(true);
  readonly choisi = signal<string | null>(null);
  readonly motif = signal('');
  readonly enCours = signal(false);
  readonly erreur = signal('');

  readonly nomChoisi = computed(() => {
    const l = this.laborantins().find((x) => x.id === this.choisi());
    return l ? `${l.prenom} ${l.nom}` : '';
  });
  readonly pret = computed(() => !!this.choisi() && (!this.data.actuel || this.motif().trim().length >= MOTIF_CHANGEMENT_MIN));

  ngOnInit(): void {
    this.labo.laborantins().subscribe({
      next: (r) => { this.laborantins.set(r.data ?? []); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreur.set(err?.error?.error ?? ''); },
    });
  }

  confier(): void {
    const idLaborantin = this.choisi();
    if (!idLaborantin || !this.pret()) return;
    this.enCours.set(true);
    this.erreur.set('');
    const motif = this.motif().trim();
    this.labo.confier(this.data.idDemande, motif ? { idLaborantin, motif } : { idLaborantin }).subscribe({
      next: (r) => { this.enCours.set(false); this.ref.close(r.data); },
      error: (err) => { this.enCours.set(false); this.erreur.set(err?.error?.error ?? err?.error?.message ?? ''); },
    });
  }
}
