// features/pharmacien/demandes-produits/demandes-produits.component.ts
//
// Demander l'ajout d'un medicament absent du catalogue national.
//
// Une pharmacie ne vend que des produits autorises, et le catalogue national
// en est la liste. Quand un produit autorise y manque, le titulaire ou un
// pharmacien adjoint le demande ici ; le super admin verifie, puis l'ajoute
// pour tout le pays, rattache la demande a un produit deja la, ou la refuse
// avec un motif. La reponse arrive dans les notifications et dans la liste.
import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ToastrService } from 'ngx-toastr';
import type { CreerDemandeProduitDto, DemandeProduitView } from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

const VIDE: CreerDemandeProduitDto = {
  libelle: '', dci: '', forme: '', dosage: '', nomCommercial: '', numeroAmm: '', laboratoire: '', commentaire: '',
};

@Component({
  selector: 'app-pharmacien-demandes-produits',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, MatButtonModule, MatCardModule, MatFormFieldModule, MatInputModule, MatProgressSpinnerModule],
  templateUrl: './demandes-produits.component.html',
  styleUrl: './demandes-produits.component.scss',
})
export class DemandesProduitsComponent implements OnInit {
  private readonly service = inject(PharmacienService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly demandes = signal<DemandeProduitView[]>([]);
  readonly chargement = signal(true);
  readonly envoi = signal(false);
  readonly erreur = signal('');
  form: CreerDemandeProduitDto = { ...VIDE };

  ngOnInit() {
    this.charger();
  }

  charger() {
    this.chargement.set(true);
    this.service.mesDemandesProduit().subscribe({
      next: (res) => {
        this.demandes.set(res.data ?? []);
        this.chargement.set(false);
      },
      error: (err) => {
        this.chargement.set(false);
        this.erreur.set(this.messageDe(err));
      },
    });
  }

  peutEnvoyer(): boolean {
    const f = this.form;
    return !this.envoi() && [f.libelle, f.dci, f.forme, f.dosage].every((v) => v.trim().length > 0);
  }

  envoyer() {
    if (!this.peutEnvoyer()) return;
    this.envoi.set(true);
    this.erreur.set('');
    // Les champs facultatifs laisses vides ne partent pas.
    const dto = Object.fromEntries(
      Object.entries(this.form).filter(([, v]) => typeof v === 'string' && v.trim().length > 0),
    ) as unknown as CreerDemandeProduitDto;
    this.service.demanderAjoutProduit(dto).subscribe({
      next: (res) => {
        this.envoi.set(false);
        this.form = { ...VIDE };
        if (res.data) this.demandes.update((l) => [res.data!, ...l]);
        this.toastr.success(this.i18n.t('PHARMACIEN.DEMANDES_PRODUIT.ENVOYEE', { numero: res.data?.numero ?? '' }));
      },
      error: (err) => {
        this.envoi.set(false);
        this.erreur.set(this.messageDe(err));
      },
    });
  }

  private messageDe(err: unknown): string {
    const e = err as { error?: { error?: string; message?: string } };
    return e?.error?.error ?? e?.error?.message ?? this.i18n.t('PHARMACIEN.DEMANDES_PRODUIT.ERR');
  }
}
