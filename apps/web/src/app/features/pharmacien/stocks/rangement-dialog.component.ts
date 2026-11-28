// features/pharmacien/stocks/rangement-dialog.component.ts
// Ranger un produit (2026-11-23) : son rayon, l'endroit exact ou il se trouve
// (« Rayon 3, etagere B », « Tiroir 12 »), et s'il se conserve au froid. Le
// comptoir le voit en servant : plus besoin de chercher dans la reserve.
//
// Seuls les rayons de la famille du produit sont proposes : on ne range pas un
// lait dans le rayon des antibiotiques (le serveur le refuse aussi).
//
// Le code-barres de la boite s'y saisit aussi (2026-11-28) : on scanne la
// boite avec la douchette, qui tape le code comme un clavier.
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import type { RayonOfficineView } from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { CategorieProduitPipe } from '../../../shared/pipes/categorie-produit.pipe';
import { codeScanne } from '../../../shared/utils/code-scanne';

export interface RangementDialogData {
  idStock: string;
  produit: string;
  categorie: RayonOfficineView['categorie'];
  idRayon: string | null;
  emplacement: string | null;
  conserverAuFroid: boolean;
  codeBarres: string | null;
  /** Tous les rayons de l'officine : la fenetre garde ceux de la famille. */
  rayons: RayonOfficineView[];
}

@Component({
  selector: 'app-rangement-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatCheckboxModule, TranslatePipe, CategorieProduitPipe],
  template: `
    <h2 mat-dialog-title class="bb-rangement__titre">
      <i class="pi pi-box" aria-hidden="true"></i> {{ 'PHARMACIEN.RANGEMENT.TITRE' | translate }}
    </h2>
    <mat-dialog-content class="bb-rangement">
      <p class="bb-rangement__produit"><strong>{{ data.produit }}</strong> · {{ data.categorie | categorieProduit }}</p>

      <label class="form-label" for="rangement-rayon">{{ 'PHARMACIEN.RANGEMENT.RAYON' | translate }}</label>
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="bb-field-full">
        <mat-select id="rangement-rayon" [(ngModel)]="idRayon">
          <mat-option [value]="null">{{ 'PHARMACIEN.RANGEMENT.SANS_RAYON' | translate }}</mat-option>
          @for (r of rayonsDeLaFamille; track r.id) {
            <mat-option [value]="r.id">{{ r.nom }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (rayonsDeLaFamille.length === 0) {
        <small class="form-hint">{{ 'PHARMACIEN.RANGEMENT.AUCUN_RAYON' | translate }}</small>
      }

      <label class="form-label" for="rangement-emplacement">{{ 'PHARMACIEN.RANGEMENT.EMPLACEMENT' | translate }}</label>
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="bb-field-full">
        <input matInput id="rangement-emplacement" maxlength="80" [(ngModel)]="emplacement"
               [placeholder]="'PHARMACIEN.RANGEMENT.EMPLACEMENT_EXEMPLE' | translate" />
      </mat-form-field>

      <mat-checkbox class="bb-rangement__froid" [(ngModel)]="conserverAuFroid">
        {{ 'PHARMACIEN.RANGEMENT.FROID' | translate }}
      </mat-checkbox>
      <small class="form-hint">{{ 'PHARMACIEN.RANGEMENT.FROID_AIDE' | translate }}</small>

      <label class="form-label bb-rangement__code" for="rangement-code">
        <i class="pi pi-barcode" aria-hidden="true"></i> {{ 'PHARMACIEN.RANGEMENT.CODE_BARRES' | translate }}
      </label>
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="bb-field-full">
        <!-- La douchette finit par Entree : elle ne doit rien declencher ici. -->
        <input matInput id="rangement-code" maxlength="60" autocomplete="off" inputmode="numeric"
               [(ngModel)]="codeBarres" (keydown.enter)="$event.preventDefault()"
               [placeholder]="'PHARMACIEN.RANGEMENT.CODE_BARRES_EXEMPLE' | translate" />
      </mat-form-field>
      <small class="form-hint">{{ 'PHARMACIEN.RANGEMENT.CODE_BARRES_AIDE' | translate }}</small>

      @if (erreur()) { <p class="bb-error-text" role="alert">{{ erreur() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" (click)="ref.close()">{{ 'COMMON.CANCEL' | translate }}</button>
      <button matButton="filled" type="button" [disabled]="enCours()" (click)="enregistrer()">
        {{ 'COMMON.SAVE' | translate }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    .bb-rangement { display: grid; gap: 6px; min-width: min(420px, 80vw); }
    .bb-rangement__titre { display: flex; align-items: center; gap: 8px; }
    .bb-rangement__produit { margin: 0 0 10px; color: var(--bb-text-secondary); }
    .bb-rangement__froid { margin-top: 8px; }
    .bb-rangement__code { display: flex; align-items: center; gap: 6px; margin-top: 12px; }
  `],
})
export class RangementDialogComponent {
  readonly data = inject<RangementDialogData>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef<RangementDialogComponent, boolean>);
  private readonly pharmacien = inject(PharmacienService);

  readonly rayonsDeLaFamille = this.data.rayons.filter((r) => r.categorie === this.data.categorie);
  idRayon: string | null = this.data.idRayon;
  emplacement = this.data.emplacement ?? '';
  conserverAuFroid = this.data.conserverAuFroid;
  codeBarres = this.data.codeBarres ?? '';

  readonly enCours = signal(false);
  readonly erreur = signal('');

  enregistrer(): void {
    this.enCours.set(true);
    this.erreur.set('');
    this.pharmacien.rangerProduit(this.data.idStock, {
      idRayon: this.idRayon,
      emplacement: this.emplacement.trim() || null,
      conserverAuFroid: this.conserverAuFroid,
      // Vide : le code est retire. Les espaces de la douchette partent ici
      // comme au serveur.
      codeBarres: codeScanne(this.codeBarres) || null,
    }).subscribe({
      next: () => { this.enCours.set(false); this.ref.close(true); },
      error: (err) => {
        this.enCours.set(false);
        this.erreur.set(err?.error?.error ?? err?.error?.message ?? '');
      },
    });
  }
}
