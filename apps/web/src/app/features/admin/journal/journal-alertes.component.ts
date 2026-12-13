// features/admin/journal/journal-alertes.component.ts
//
// S7c : l'historique des alertes de surveillance parties par e-mail (S7a).
//
// Ce que l'on voit ici est ce qui est parti : les lignes du message, des
// chiffres et des roles, jamais un nom ni un texte medical. Une alerte sans
// destinataire se signale : elle n'a prevenu personne.
import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { AlerteSurveillanceView, FiltreAlertesDto } from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

/** Les types que la surveillance (S7a) peut envoyer. */
export const TYPES_ALERTE = [
  'CONNEXIONS_ECHOUEES', 'REFUS_ACCES', 'ERREURS_SERVEUR', 'EXPORT_MASSIF',
  'SAUVEGARDE', 'COPIE_DISTANTE', 'ESSAI_RESTAURATION', 'ESSAI',
] as const;

@Component({
  selector: 'app-journal-alertes',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslatePipe,
    MatCardModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatButtonModule, MatIconModule, MatProgressSpinnerModule,
  ],
  templateUrl: './journal-alertes.component.html',
  styleUrl: './journal.component.scss',
})
export class JournalAlertesComponent implements OnInit {
  private admin = inject(AdminService);
  private i18n = inject(I18nService);

  readonly types = TYPES_ALERTE;

  du = signal('');
  au = signal('');
  type = signal('');
  page = signal(1);

  lignes = signal<AlerteSurveillanceView[]>([]);
  total = signal(0);
  totalPages = signal(0);
  chargement = signal(true);
  erreur = signal('');
  ouverte = signal<string | null>(null);

  ngOnInit(): void {
    this.rechercher();
  }

  /** Le nom d'un type connu, ou le code tel quel : un type ajoute plus tard s'affiche quand meme. */
  libelleType(type: string): string {
    const cle = 'ADMIN.JOURNAL.ALERTES.TYPE_' + type;
    const traduit = this.i18n.t(cle);
    return traduit === cle ? type : traduit;
  }

  libelleEtat(etat: string): string {
    const cle = 'ADMIN.JOURNAL.ALERTES.ETAT_' + etat;
    const traduit = this.i18n.t(cle);
    return traduit === cle ? etat : traduit;
  }

  enAlerte(a: AlerteSurveillanceView): boolean {
    return a.etat === 'ALERTE' || a.etat === 'RAPPEL';
  }

  basculer(id: string): void {
    this.ouverte.set(this.ouverte() === id ? null : id);
  }

  rechercher(page = 1): void {
    this.page.set(page);
    this.chargement.set(true);
    this.erreur.set('');
    this.ouverte.set(null);
    this.admin.listerAlertesSurveillance(this.criteres()).subscribe({
      next: (r) => {
        this.lignes.set(r.data?.lignes ?? []);
        this.total.set(r.data?.meta?.total ?? 0);
        this.totalPages.set(r.data?.meta?.totalPages ?? 0);
        this.chargement.set(false);
      },
      error: (e: { error?: { error?: string } }) => {
        this.chargement.set(false);
        this.erreur.set(e?.error?.error ?? this.i18n.t('ADMIN.JOURNAL.ERR_RECHERCHE'));
      },
    });
  }

  reinitialiser(): void {
    this.du.set('');
    this.au.set('');
    this.type.set('');
    this.rechercher();
  }

  private criteres(): FiltreAlertesDto {
    return {
      du: this.du() || undefined,
      au: this.au() || undefined,
      type: this.type() || undefined,
      page: this.page(),
      limit: 50,
    };
  }
}
