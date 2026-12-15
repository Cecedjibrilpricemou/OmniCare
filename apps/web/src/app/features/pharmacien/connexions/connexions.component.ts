import { CommonModule, DatePipe } from '@angular/common';
import { Component, InjectionToken, OnInit, inject, signal } from '@angular/core';
import type { ApiResponse } from '@baobaoheath/shared-types';
import { ApiService } from '../../../core/services/api.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

type EvenementConnexion = {
  id: string;
  type: 'CONNEXION_REUSSIE' | 'ECHEC_AUTHENTIFICATION' | 'ECHEC_CODE' | 'DECONNEXION';
  ipAdresse: string | null;
  userAgent: string | null;
  creeLe: string;
  utilisateur: {
    id: string;
    prenom: string;
    nom: string;
    email: string | null;
  } | null;
};

type JournalConnexions = {
  items: EvenementConnexion[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * D'ou lire le journal (lot B des parametres, 2026-12-15) : l'officine par
 * defaut, l'etablissement pour le responsable d'une clinique ou d'un hopital.
 */
export interface SourceConnexions {
  url: string;
  /** La phrase sous le titre. */
  sousTitreKey: string;
}
export const SOURCE_CONNEXIONS = new InjectionToken<SourceConnexions>('SOURCE_CONNEXIONS', {
  factory: () => ({ url: '/pharmacien/connexions', sousTitreKey: 'PHARMACIEN.CONNEXIONS.SUB' }),
});

@Component({
  selector: 'app-pharmacien-connexions',
  standalone: true,
  imports: [CommonModule, DatePipe, TranslatePipe],
  templateUrl: './connexions.component.html',
  styleUrl: './connexions.component.scss',
})
export class ConnexionsComponent implements OnInit {
  private readonly api = inject(ApiService);
  readonly source = inject(SOURCE_CONNEXIONS);

  readonly journal = signal<JournalConnexions | null>(null);
  readonly isLoading = signal(true);
  readonly erreur = signal(false);

  ngOnInit(): void {
    this.charger(1);
  }

  charger(page: number): void {
    this.isLoading.set(true);
    this.erreur.set(false);
    this.api.get<ApiResponse<JournalConnexions>>(this.source.url, {
      page: String(page),
      limit: '25',
    }).subscribe({
      next: (response) => {
        if (response.success && response.data) {
          this.journal.set(response.data);
        } else {
          this.erreur.set(true);
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.erreur.set(true);
        this.isLoading.set(false);
      },
    });
  }
}
