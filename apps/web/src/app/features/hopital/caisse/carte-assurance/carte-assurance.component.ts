// features/hopital/caisse/carte-assurance — la carte d'assurance du patient,
// presentee a la caisse (l'argent des cliniques, lot 5a, 2026-12-03).
//
// Le meme parcours qu'au comptoir de la pharmacie : la carte scannee (ou son
// code tape par une douchette), son controle, la photo de la fiche comparee au
// patient present quand elle existe, puis l'application a la facture. Le taux
// de la carte vaut pour tous les actes, sauf ceux que l'assureur retire de ses
// contrats.
import { Component, OnDestroy, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { CarteAssuranceVerifieeView, FactureCaisseView } from '@baobaoheath/shared-types';

import { CaisseCliniqueService } from '../../../../core/services/caisse-clinique.service';
import { I18nService } from '../../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { QrScannerComponent } from '../../../../shared/components/qr-scanner/qr-scanner.component';

@Component({
  selector: 'app-carte-assurance-caisse',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, TranslatePipe, QrScannerComponent],
  templateUrl: './carte-assurance.component.html',
  styleUrl: './carte-assurance.component.scss',
})
export class CarteAssuranceCaisseComponent implements OnDestroy {
  private readonly caisse = inject(CaisseCliniqueService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly facture = input.required<FactureCaisseView>();
  /** La facture, une fois la carte appliquee. */
  readonly appliquee = output<FactureCaisseView>();
  readonly ferme = output<void>();

  readonly jeton = signal('');
  readonly scanner = signal(false);
  readonly enCours = signal(false);
  readonly carte = signal<CarteAssuranceVerifieeView | null>(null);
  readonly photo = signal<string | null>(null);
  readonly photoComparee = signal(false);

  ngOnDestroy(): void {
    this.libererPhoto();
  }

  onScan(texte: string): void {
    this.scanner.set(false);
    this.jeton.set(texte.trim());
    this.verifier();
  }

  verifier(): void {
    const jeton = this.jeton().trim();
    if (!jeton || this.enCours()) return;
    this.enCours.set(true);
    this.caisse.verifierCarte(jeton).subscribe({
      next: (r) => {
        this.enCours.set(false);
        const carte = r.data ?? null;
        this.carte.set(carte);
        this.chargerPhoto(carte);
      },
      error: (e) => this.erreur(e),
    });
  }

  peutAppliquer(): boolean {
    const c = this.carte();
    return !!c && c.eligible && !this.enCours() && (!c.photoAComparer || this.photoComparee());
  }

  appliquer(): void {
    const c = this.carte();
    if (!c || !this.peutAppliquer()) return;
    this.enCours.set(true);
    this.caisse.appliquerAssurance(this.facture().id, {
      jetonCarte: c.jetonCarte,
      ...(c.photoAComparer ? { photoComparee: this.photoComparee() } : {}),
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.appliquee.emit(r.data);
        this.toastr.success(this.i18n.t('HOPITAL.CAISSE.ASSURANCE_APPLIQUEE'));
        this.oublier();
      },
      error: (e) => this.erreur(e),
    });
  }

  oublier(): void {
    this.libererPhoto();
    this.photoComparee.set(false);
    this.jeton.set('');
    this.carte.set(null);
  }

  private chargerPhoto(carte: CarteAssuranceVerifieeView | null): void {
    this.libererPhoto();
    this.photoComparee.set(false);
    if (!carte?.photoDisponible) return;
    this.caisse.photoCarte(carte.jetonCarte).subscribe({
      next: (image) => this.photo.set(URL.createObjectURL(image)),
      // Sans photo affichable, la confirmation reste impossible.
      error: () => this.photo.set(null),
    });
  }

  private libererPhoto(): void {
    const url = this.photo();
    if (url) URL.revokeObjectURL(url);
    this.photo.set(null);
  }

  private erreur(e: unknown): void {
    this.enCours.set(false);
    const r = e as { error?: { error?: string } };
    this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
