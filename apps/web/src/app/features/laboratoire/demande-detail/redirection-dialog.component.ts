// features/laboratoire/demande-detail/redirection-dialog.component.ts
// Renvoyer une demande vers un autre laboratoire (2026-11-28).
//
// Le laboratoire ne peut pas faire la demande - automate en panne, reactif
// epuise, examen hors de son plateau. Plutot que de l'annuler et de laisser le
// prescripteur tout recommencer, il la renvoie vers un autre laboratoire de la
// plateforme, avant le prelevement, avec un motif. Le prescripteur et le
// patient sont prevenus par le serveur.
//
// La liste est celle du prescripteur (ChoixLaboratoireComponent), avec la
// couverture des examens de la demande, sans le laboratoire lui-meme.
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { ChoixLaboratoire, ChoixLaboratoireComponent } from '../../../shared/components/choix-laboratoire/choix-laboratoire.component';

export interface RedirectionDialogData {
  idDemande: string;
  numero: string;
  /** Les examens de la demande : la couverture de chaque laboratoire s'y rapporte. */
  examens: string[];
}

/** Ce que la fenetre rend quand la demande est partie. */
export interface RedirectionFaite {
  vers: string;
}

export const MOTIF_MIN = 5;

@Component({
  selector: 'app-redirection-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, TranslatePipe, ChoixLaboratoireComponent],
  template: `
    <h2 mat-dialog-title class="bb-redir__titre">
      <i class="pi pi-directions" aria-hidden="true"></i> {{ 'LABO.REDIRECTION.TITRE' | translate: { numero: data.numero } }}
    </h2>
    <mat-dialog-content class="bb-redir">
      <p class="bb-redir__aide">{{ 'LABO.REDIRECTION.AIDE' | translate }}</p>

      <label class="form-label" for="redir-motif">{{ 'LABO.REDIRECTION.MOTIF' | translate }} *</label>
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="bb-field-full">
        <textarea matInput id="redir-motif" rows="2" maxlength="500" [ngModel]="motif()" (ngModelChange)="motif.set($event)"
                  [placeholder]="'LABO.REDIRECTION.MOTIF_EXEMPLE' | translate"></textarea>
      </mat-form-field>

      <!-- La liste dit deja, laboratoire par laboratoire, les examens qu'il ne
           realise pas : pas de second avertissement en dessous. -->
      <app-choix-laboratoire [examens]="data.examens" [chargeur]="chargeur" (choisi)="choix.set($event)" />

      @if (erreur()) { <p class="bb-error-text" role="alert">{{ erreur() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" (click)="ref.close()">{{ 'COMMON.CANCEL' | translate }}</button>
      <button matButton="filled" type="button" [disabled]="!pret() || enCours()" (click)="rediriger()">
        <i class="pi pi-send" aria-hidden="true"></i>
        {{ (choix() ? 'LABO.REDIRECTION.CONFIRMER_VERS' : 'LABO.REDIRECTION.CONFIRMER') | translate: { nom: choix()?.nom ?? '' } }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    .bb-redir { display: grid; gap: 8px; min-width: min(560px, 82vw); }
    .bb-redir__titre { display: flex; align-items: center; gap: 8px; }
    .bb-redir__aide { margin: 0 0 6px; color: var(--bb-text-secondary); }
  `],
})
export class RedirectionDialogComponent {
  readonly data = inject<RedirectionDialogData>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef<RedirectionDialogComponent, RedirectionFaite | undefined>);
  private readonly labo = inject(LaboratoireService);

  readonly motif = signal('');
  readonly choix = signal<ChoixLaboratoire | null>(null);
  readonly enCours = signal(false);
  readonly erreur = signal('');

  /** La liste du laboratoire : la couverture des examens, sans lui-meme. */
  readonly chargeur = (_ids: string[], toutLePays: boolean) => this.labo.choixRedirection(this.data.idDemande, toutLePays);

  readonly pret = computed(() => !!this.choix() && this.motif().trim().length >= MOTIF_MIN);

  rediriger(): void {
    const choix = this.choix();
    if (!choix || !this.pret()) return;
    this.enCours.set(true);
    this.erreur.set('');
    this.labo.redirigerDemande(this.data.idDemande, { idLaboratoire: choix.id, motif: this.motif().trim() }).subscribe({
      next: () => { this.enCours.set(false); this.ref.close({ vers: choix.nom }); },
      error: (err) => {
        this.enCours.set(false);
        this.erreur.set(err?.error?.error ?? err?.error?.message ?? '');
      },
    });
  }
}
