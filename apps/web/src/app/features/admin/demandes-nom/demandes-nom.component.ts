// features/admin/demandes-nom/demandes-nom.component.ts
//
// Les demandes de changement de nom des structures (2026-12-31).
//
// Une liste a gauche, la demande ouverte a droite. Le super admin lit
// l'objectif et l'explication, puis :
//   - valide, en corrigeant au besoin le nom demande ;
//   - ou refuse, toujours avec un motif, que le responsable lira.
// Les changements faits directement par le super admin y figurent aussi.
import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ToastrService } from 'ngx-toastr';
import type { DemandeNomView, StatutDemandeNom } from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

/** `null` : toutes les demandes. */
type Filtre = StatutDemandeNom | null;

const MOTIF_MIN = 5;

@Component({
  selector: 'app-admin-demandes-nom',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, MatButtonModule, MatCardModule, MatFormFieldModule, MatIconModule, MatInputModule, MatProgressSpinnerModule],
  templateUrl: './demandes-nom.component.html',
  styleUrl: './demandes-nom.component.scss',
})
export class DemandesNomAdminComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly i18n = inject(I18nService);
  private readonly toastr = inject(ToastrService);

  readonly filtres: Filtre[] = ['EN_ATTENTE', 'ACCEPTEE', 'REFUSEE', 'DIRECTE', null];

  readonly filtre = signal<Filtre>('EN_ATTENTE');
  readonly demandes = signal<DemandeNomView[]>([]);
  readonly chargement = signal(true);
  readonly erreur = signal('');
  readonly ouverte = signal<DemandeNomView | null>(null);
  readonly enCours = signal(false);
  nomRetenu = '';
  motif = '';

  constructor(iconRegistry: MatIconRegistry) {
    iconRegistry.registerFontClassAlias('pi', 'pi');
  }

  ngOnInit() {
    this.charger();
  }

  cleFiltre(f: Filtre): string {
    return 'NOM_STRUCTURE.ADMIN.FILTRE_' + (f ?? 'TOUTES');
  }

  choisirFiltre(f: Filtre) {
    this.filtre.set(f);
    this.ouvrir(null);
    this.charger();
  }

  charger() {
    this.chargement.set(true);
    this.erreur.set('');
    this.admin.demandesNom(this.filtre() ?? undefined).subscribe({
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

  ouvrir(d: DemandeNomView | null) {
    this.ouverte.set(d);
    this.nomRetenu = d?.nomDemande ?? '';
    this.motif = '';
  }

  peutValider(): boolean {
    const n = this.nomRetenu.trim();
    return !this.enCours() && n.length >= 2 && n.length <= 160;
  }

  valider() {
    const d = this.ouverte();
    if (!d || !this.peutValider()) return;
    this.decider(this.admin.accepterDemandeNom(d.id, { nomRetenu: this.nomRetenu.trim() }), 'NOM_STRUCTURE.ADMIN.VALIDEE');
  }

  peutRefuser(): boolean {
    return !this.enCours() && this.motif.trim().length >= MOTIF_MIN;
  }

  refuser() {
    const d = this.ouverte();
    if (!d || !this.peutRefuser()) return;
    this.decider(this.admin.refuserDemandeNom(d.id, this.motif.trim()), 'NOM_STRUCTURE.ADMIN.REFUSEE');
  }

  /** Une decision prise sort la demande de la file d'attente. */
  private decider(appel: ReturnType<AdminService['refuserDemandeNom']>, cleSucces: string) {
    this.enCours.set(true);
    appel.subscribe({
      next: () => {
        this.enCours.set(false);
        this.toastr.success(this.i18n.t(cleSucces));
        this.ouvrir(null);
        this.charger();
      },
      error: (err) => {
        this.enCours.set(false);
        this.toastr.error(this.messageDe(err));
      },
    });
  }

  private messageDe(err: unknown): string {
    const e = err as { error?: { error?: string; message?: string } };
    return e?.error?.error ?? e?.error?.message ?? this.i18n.t('NOM_STRUCTURE.ADMIN.ERR');
  }
}
