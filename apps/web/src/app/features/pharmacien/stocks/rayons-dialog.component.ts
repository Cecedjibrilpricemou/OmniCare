// features/pharmacien/stocks/rayons-dialog.component.ts
// Organiser les rayons de l'officine (2026-11-23), reserve au titulaire.
//
// Une liste de depart inspiree des pharmacies reelles est posee a la premiere
// visite (laits 1er age, solaires, anti-moustiques...). Le titulaire ajoute,
// renomme ou retire ses rayons, famille par famille. Retirer un rayon ne touche
// pas au stock : ses produits restent, sans rayon - la fenetre le dit avant.
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { CategorieProduit, RayonOfficineView } from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { CategorieProduitPipe } from '../../../shared/pipes/categorie-produit.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { ConfirmDialogComponent, ConfirmDialogData } from '../../../shared/components/confirm-dialog/confirm-dialog.component';

/** L'ordre des familles : celui du catalogue. */
export const FAMILLES: CategorieProduit[] = [
  'MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE',
  'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE',
];

@Component({
  selector: 'app-rayons-dialog',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, TranslatePipe, CategorieProduitPipe],
  template: `
    <h2 mat-dialog-title class="bb-rayons__titre">
      <i class="pi pi-th-large" aria-hidden="true"></i> {{ 'PHARMACIEN.RAYONS.TITRE' | translate }}
    </h2>
    <mat-dialog-content class="bb-rayons">
      <p class="bb-rayons__aide">{{ 'PHARMACIEN.RAYONS.AIDE' | translate }}</p>

      @for (f of familles; track f) {
        <section class="bb-rayons__famille">
          <h3>{{ f | categorieProduit }}</h3>
          <ul>
            @for (r of rayonsDe(f); track r.id) {
              <li>
                @if (enEdition() === r.id) {
                  <input class="bb-rayons__saisie" [(ngModel)]="nomEdite" maxlength="60"
                         [attr.aria-label]="'PHARMACIEN.RAYONS.RENOMMER' | translate"
                         (keydown.enter)="renommer(r)" (keydown.escape)="enEdition.set(null)" />
                  <button type="button" class="bb-rayons__btn" (click)="renommer(r)" [disabled]="enCours()">
                    <i class="pi pi-check" aria-hidden="true"></i><span class="sr-only">{{ 'COMMON.SAVE' | translate }}</span>
                  </button>
                } @else {
                  <span class="bb-rayons__nom">{{ r.nom }}</span>
                  <span class="bb-rayons__compte">{{ 'PHARMACIEN.RAYONS.PRODUITS' | translate: { n: r.produits } }}</span>
                  <button type="button" class="bb-rayons__btn" (click)="editer(r)" [disabled]="enCours()"
                          [attr.aria-label]="('PHARMACIEN.RAYONS.RENOMMER' | translate) + ' — ' + r.nom">
                    <i class="pi pi-pencil" aria-hidden="true"></i>
                  </button>
                  <button type="button" class="bb-rayons__btn bb-rayons__btn--retirer" (click)="retirer(r)" [disabled]="enCours()"
                          [attr.aria-label]="('PHARMACIEN.RAYONS.RETIRER' | translate) + ' — ' + r.nom">
                    <i class="pi pi-trash" aria-hidden="true"></i>
                  </button>
                }
              </li>
            }
          </ul>
          <div class="bb-rayons__ajout">
            <input class="bb-rayons__saisie" maxlength="60" [ngModel]="nouveaux()[f] ?? ''"
                   (ngModelChange)="nouveau(f, $event)" (keydown.enter)="ajouter(f)"
                   [placeholder]="'PHARMACIEN.RAYONS.NOUVEAU' | translate"
                   [attr.aria-label]="('PHARMACIEN.RAYONS.NOUVEAU' | translate) + ' — ' + (f | categorieProduit)" />
            <button type="button" class="bb-rayons__btn" (click)="ajouter(f)" [disabled]="enCours() || (nouveaux()[f] ?? '').trim().length < 2">
              <i class="pi pi-plus" aria-hidden="true"></i> {{ 'PHARMACIEN.RAYONS.AJOUTER' | translate }}
            </button>
          </div>
        </section>
      }
      @if (erreur()) { <p class="bb-error-text" role="alert">{{ erreur() }}</p> }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton="filled" type="button" (click)="ref.close(modifie)">{{ 'COMMON.CLOSE' | translate }}</button>
    </mat-dialog-actions>
  `,
  styles: [`
    .bb-rayons { display: grid; gap: 14px; min-width: min(560px, 86vw); }
    .bb-rayons__titre { display: flex; align-items: center; gap: 8px; }
    .bb-rayons__aide { margin: 0; font-size: 13px; color: var(--bb-text-secondary); }
    .bb-rayons__famille h3 { margin: 0 0 6px; font-size: 13px; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; color: var(--bb-text-muted); }
    .bb-rayons__famille ul { list-style: none; margin: 0 0 6px; padding: 0; display: grid; gap: 4px; }
    .bb-rayons__famille li { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 10px; background: var(--bb-surface-1); border: 1px solid var(--bb-border-light); }
    .bb-rayons__nom { flex: 1; font-weight: 600; color: var(--bb-text-primary); }
    .bb-rayons__compte { font-size: 12px; color: var(--bb-text-muted); }
    .bb-rayons__ajout { display: flex; gap: 8px; }
    .bb-rayons__saisie { flex: 1; min-width: 0; height: 34px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--bb-border); background: var(--bb-surface-card); color: var(--bb-text-primary); font: inherit; }
    .bb-rayons__btn { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--bb-border); background: var(--bb-surface-card); color: var(--bb-primary); cursor: pointer; font: inherit; font-size: 13px; font-weight: 600; }
    .bb-rayons__btn:disabled { opacity: .5; cursor: not-allowed; }
    .bb-rayons__btn--retirer { color: var(--bb-danger); }
  `],
})
export class RayonsDialogComponent {
  readonly ref = inject(MatDialogRef<RayonsDialogComponent, boolean>);
  private readonly pharmacien = inject(PharmacienService);
  private readonly i18n = inject(I18nService);
  private readonly dialog = inject(MatDialog);

  readonly familles = FAMILLES;
  readonly rayons = signal<RayonOfficineView[]>(inject<{ rayons: RayonOfficineView[] }>(MAT_DIALOG_DATA).rayons);
  readonly nouveaux = signal<Partial<Record<CategorieProduit, string>>>({});
  readonly enEdition = signal<string | null>(null);
  readonly enCours = signal(false);
  readonly erreur = signal('');
  nomEdite = '';
  /** La page recharge son stock si un rayon a change. */
  modifie = false;

  private readonly parFamille = computed(() => {
    const m = new Map<CategorieProduit, RayonOfficineView[]>();
    for (const r of this.rayons()) m.set(r.categorie, [...(m.get(r.categorie) ?? []), r]);
    return m;
  });
  rayonsDe(f: CategorieProduit): RayonOfficineView[] { return this.parFamille().get(f) ?? []; }

  nouveau(f: CategorieProduit, nom: string): void { this.nouveaux.update((n) => ({ ...n, [f]: nom })); }

  ajouter(f: CategorieProduit): void {
    const nom = (this.nouveaux()[f] ?? '').trim();
    if (nom.length < 2) return;
    this.appel(this.pharmacien.creerRayon({ nom, categorie: f }), (r) => {
      this.rayons.update((l) => [...l, r]);
      this.nouveau(f, '');
    });
  }

  editer(r: RayonOfficineView): void { this.nomEdite = r.nom; this.enEdition.set(r.id); }

  renommer(r: RayonOfficineView): void {
    const nom = this.nomEdite.trim();
    if (nom.length < 2 || nom === r.nom) { this.enEdition.set(null); return; }
    this.appel(this.pharmacien.renommerRayon(r.id, { nom }), (maj) => {
      this.rayons.update((l) => l.map((x) => (x.id === r.id ? maj : x)));
      this.enEdition.set(null);
    });
  }

  retirer(r: RayonOfficineView): void {
    const faire = () => this.appel(this.pharmacien.supprimerRayon(r.id), () => this.rayons.update((l) => l.filter((x) => x.id !== r.id)));
    // Un rayon vide part sans question ; sinon on dit ce que deviennent ses produits.
    if (r.produits === 0) { faire(); return; }
    const data: ConfirmDialogData = {
      titre: this.i18n.t('PHARMACIEN.RAYONS.RETIRER'),
      texte: this.i18n.t('PHARMACIEN.RAYONS.RETIRER_CONFIRMER', { nom: r.nom, n: r.produits }),
      confirmer: this.i18n.t('PHARMACIEN.RAYONS.RETIRER'),
      annuler: this.i18n.t('COMMON.CANCEL'),
      icone: 'pi-trash',
      danger: true,
    };
    this.dialog.open(ConfirmDialogComponent, { data, width: '400px', autoFocus: false })
      .afterClosed().subscribe((ok) => { if (ok) faire(); });
  }

  private appel<T>(obs: import('rxjs').Observable<{ data?: T }>, ok: (d: T) => void): void {
    this.enCours.set(true);
    this.erreur.set('');
    obs.subscribe({
      next: (res) => { this.enCours.set(false); this.modifie = true; ok(res.data as T); },
      error: (err) => {
        this.enCours.set(false);
        this.erreur.set(err?.error?.error ?? err?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
