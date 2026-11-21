// features/admin/envois/envois.component.ts
//
// Le registre des envois (P9) : les SMS et courriels sortis de la plateforme,
// et surtout ceux qui ne sont pas partis.
//
// Le serveur relance seul un echec (1 min, 10 min, 1 h) avant de l'abandonner.
// Cet ecran sert a voir ce qui reste en panne, et a renvoyer a la main une
// fois la cause reglee - une adresse corrigee, un expediteur reconfigure.
//
// **Un message sensible ne se renvoie pas** : code de connexion, identifiants.
// Il n'est pas conserve ; l'ecran le dit au lieu de montrer un bouton mort.
//
// Tous les champs sont des signaux : l'application est zoneless.
import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ToastrService } from 'ngx-toastr';
import type { CanalEnvoi, EnvoiSortantView, StatutEnvoi } from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-envois',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslatePipe,
    MatCardModule, MatFormFieldModule, MatSelectModule,
    MatButtonModule, MatIconModule, MatProgressSpinnerModule,
  ],
  templateUrl: './envois.component.html',
  styleUrl: './envois.component.scss',
})
export class EnvoisComponent implements OnInit {
  private admin = inject(AdminService);
  private i18n = inject(I18nService);
  private toastr = inject(ToastrService);

  readonly statuts: StatutEnvoi[] = ['ECHEC', 'ABANDONNE', 'ENVOYE'];
  readonly canaux: CanalEnvoi[] = ['SMS', 'EMAIL'];

  // On ouvre sur les echecs : c'est ce qui demande une action.
  statut = signal<StatutEnvoi | ''>('ECHEC');
  canal = signal<CanalEnvoi | ''>('');
  page = signal(1);

  envois = signal<EnvoiSortantView[]>([]);
  compteurs = signal<Record<StatutEnvoi, number>>({ ENVOYE: 0, ECHEC: 0, ABANDONNE: 0 });
  total = signal(0);
  totalPages = signal(0);
  chargement = signal(true);
  erreur = signal('');
  /** L'envoi en cours de renvoi : son bouton attend, les autres non. */
  enRenvoi = signal<string | null>(null);

  constructor(iconRegistry: MatIconRegistry) {
    iconRegistry.registerFontClassAlias('pi', 'pi');
  }

  ngOnInit() {
    this.charger();
  }

  /** Depuis un compteur : n'afficher que ce statut. */
  filtrerSur(s: StatutEnvoi) {
    this.statut.set(s);
    this.charger();
  }

  charger(page = 1) {
    this.page.set(page);
    this.chargement.set(true);
    this.erreur.set('');
    this.admin.envois({
      statut: this.statut() || undefined,
      canal: this.canal() || undefined,
      page,
      limit: 50,
    }).subscribe({
      next: (res) => {
        const d = res.data;
        this.envois.set(d?.envois ?? []);
        this.compteurs.set(d?.compteurs ?? { ENVOYE: 0, ECHEC: 0, ABANDONNE: 0 });
        this.total.set(d?.meta?.total ?? 0);
        this.totalPages.set(d?.meta?.totalPages ?? 0);
        this.chargement.set(false);
      },
      error: (err) => {
        this.chargement.set(false);
        this.erreur.set(this.messageDe(err, 'ADMIN.ENVOIS.ERR_CHARGEMENT'));
      },
    });
  }

  renvoyer(e: EnvoiSortantView) {
    this.enRenvoi.set(e.id);
    this.admin.renvoyerEnvoi(e.id).subscribe({
      next: () => {
        this.enRenvoi.set(null);
        this.toastr.success(this.i18n.t('ADMIN.ENVOIS.RENVOYE'));
        this.charger(this.page());
      },
      error: (err) => {
        this.enRenvoi.set(null);
        // Le message du serveur porte la cause (operateur, adresse...) : on
        // l'affiche tel quel, puis on relit - le compteur d'essais a bouge.
        this.toastr.error(this.messageDe(err, 'ADMIN.ENVOIS.ERR_RENVOI'));
        this.charger(this.page());
      },
    });
  }

  private messageDe(err: unknown, cle: string): string {
    const e = err as { error?: { error?: string; message?: string } };
    return e?.error?.error ?? e?.error?.message ?? this.i18n.t(cle);
  }
}
