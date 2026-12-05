// shared/components/orientation-dialog — lot O2 (2026-12-05).
//
// Un patient oriente est verrouille : un seul medecin l'attend. Ce dialogue
// est la seule porte pour en sortir :
//  - « Changer de medecin » (l'accueil, le responsable) : annule et reoriente
//    d'un geste ;
//  - « Passer la main » (le medecin lui-meme, meme en pleine consultation) ;
//  - « Annuler l'orientation » : plus personne n'attend le patient.
// Le motif est toujours obligatoire : l'ancien medecin le lira, la fiche le
// garde. Le patient, lui, ne le voit pas.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { EpisodeSoinsView, PersonneRefView } from '@baobaoheath/shared-types';
import { HopitalService, MedecinRefView } from '../../../core/services/hopital.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { NomPraticienPipe, nomPraticien } from '../../pipes/nom-praticien.pipe';
import { ListeRechercheComponent, OptionListe } from '../liste-recherche/liste-recherche.component';

export type ModeOrientation = 'changer' | 'passer' | 'annuler';

export interface OrientationDialogData {
  mode: ModeOrientation;
  idEpisode: string;
  numero: string;
  /** Le medecin qui attend le patient aujourd'hui. */
  actuel: PersonneRefView;
}

export const MOTIF_ORIENTATION_MIN = 3;

@Component({
  selector: 'app-orientation-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, TranslatePipe, NomPraticienPipe, ListeRechercheComponent],
  template: `
    <h2 mat-dialog-title class="bb-ordlg__titre">
      <i class="pi" [class.pi-directions]="data.mode !== 'annuler'" [class.pi-times-circle]="data.mode === 'annuler'" aria-hidden="true"></i>
      {{ 'HOPITAL.ORIENTATION.TITRE_' + cle | translate: { numero: data.numero } }}
    </h2>
    <mat-dialog-content class="bb-ordlg">
      <p class="bb-ordlg__actuel" data-role="actuel">{{ 'HOPITAL.ORIENTATION.ACTUEL' | translate: { nom: (data.actuel | nomPraticien) } }}</p>
      <p class="bb-ordlg__aide">{{ 'HOPITAL.ORIENTATION.AIDE_' + cle | translate }}</p>

      @if (data.mode !== 'annuler') {
        <label class="form-label" for="ordlg-medecin">{{ 'HOPITAL.ORIENTATION.NOUVEAU' | translate }} *</label>
        @if (chargement()) {
          <div class="bb-skeleton" style="height:48px;border-radius:12px"></div>
        } @else if (options().length === 0) {
          <p class="bb-ordlg__vide" data-role="aucun">{{ 'HOPITAL.ORIENTATION.AUCUN_MEDECIN' | translate }}</p>
        } @else {
          <app-liste-recherche inputId="ordlg-medecin" [options]="options()" [ngModel]="choisi()" (ngModelChange)="choisi.set($event)" />
        }
      }

      <label class="form-label" for="ordlg-motif">{{ 'HOPITAL.ORIENTATION.MOTIF' | translate }} *</label>
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="bb-field-full">
        <textarea matInput id="ordlg-motif" rows="2" maxlength="500" [ngModel]="motif()" (ngModelChange)="motif.set($event)"
                  [placeholder]="'HOPITAL.ORIENTATION.MOTIF_EXEMPLE' | translate"></textarea>
      </mat-form-field>

      @if (erreur()) { <p class="bb-error-text" role="alert">{{ erreur() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" (click)="ref.close()">{{ 'COMMON.CANCEL' | translate }}</button>
      <button matButton="filled" type="button" data-action="confirmer" [disabled]="!pret() || enCours()" (click)="valider()"
              [class.bb-ordlg__danger]="data.mode === 'annuler'">
        <i [class]="enCours() ? 'pi pi-spinner pi-spin' : 'pi pi-check'" aria-hidden="true"></i>
        {{ 'HOPITAL.ORIENTATION.CONFIRMER_' + cle | translate }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    .bb-ordlg { display: grid; gap: 8px; min-width: min(480px, 82vw); }
    .bb-ordlg__titre { display: flex; align-items: center; gap: 8px; }
    .bb-ordlg__actuel { margin: 0; font-weight: 700; }
    .bb-ordlg__aide { margin: 0 0 4px; color: var(--bb-text-secondary); }
    .bb-ordlg__vide { margin: 0; padding: 12px; border-radius: 12px; background: var(--bb-surface-1); color: var(--bb-text-secondary); }
    .bb-ordlg__danger { background: var(--bb-danger) !important; color: #fff !important; }
  `],
})
export class OrientationDialogComponent implements OnInit {
  readonly data = inject<OrientationDialogData>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef<OrientationDialogComponent, EpisodeSoinsView | undefined>);
  private readonly hopital = inject(HopitalService);

  /** Le suffixe des textes : CHANGER, PASSER ou ANNULER. */
  readonly cle = this.data.mode.toUpperCase();

  readonly medecins = signal<MedecinRefView[]>([]);
  readonly chargement = signal(this.data.mode !== 'annuler');
  readonly choisi = signal('');
  readonly motif = signal('');
  readonly enCours = signal(false);
  readonly erreur = signal('');

  /** Le medecin actuel n'est pas propose : on ne change pas pour le meme. */
  readonly options = computed<OptionListe[]>(() => this.medecins()
    .filter((m) => m.id !== this.data.actuel.id)
    .map((m) => ({ valeur: m.id, libelle: nomPraticien(m), detail: m.service?.nom ?? undefined })));

  readonly pret = computed(() =>
    this.motif().trim().length >= MOTIF_ORIENTATION_MIN && (this.data.mode === 'annuler' || !!this.choisi()));

  ngOnInit(): void {
    if (this.data.mode === 'annuler') return;
    this.hopital.listerMedecins().subscribe({
      next: (r) => { this.medecins.set(r.data ?? []); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreur.set(err?.error?.error ?? ''); },
    });
  }

  valider(): void {
    if (!this.pret() || this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set('');
    const motif = this.motif().trim();
    const appel = this.data.mode === 'annuler'
      ? this.hopital.annulerOrientation(this.data.idEpisode, { motif })
      : this.hopital.changerMedecin(this.data.idEpisode, { idMedecin: this.choisi(), motif });
    appel.subscribe({
      next: (r) => { this.enCours.set(false); this.ref.close(r.data); },
      error: (err) => { this.enCours.set(false); this.erreur.set(err?.error?.error ?? err?.error?.message ?? ''); },
    });
  }
}
