// features/admin/journal/journal-connexions.component.ts
//
// S7c : qui s'est connecte, quand, d'ou — et qui a echoue.
//
// L'identifiant tape lors d'un echec n'arrive jamais jusqu'ici : pour un
// compte inconnu, la ligne dit seulement « identifiant inconnu ». Comme le
// reste du journal, cette lecture est elle-meme journalisee cote API.
import { Component, OnInit, inject, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type {
  ConnexionPlateformeView,
  FiltreConnexionsDto,
  TypeEvenementConnexionView,
} from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { ChoixPersonneComponent } from './choix-personne.component';

export const TYPES_CONNEXION: TypeEvenementConnexionView[] = [
  'CONNEXION_REUSSIE', 'ECHEC_AUTHENTIFICATION', 'ECHEC_CODE', 'DECONNEXION',
];

/** « Chrome · Windows », « Android », ou null quand l'en-tete ne dit rien. */
export function appareilLisible(l: { navigateur: string | null; systeme: string | null }): string | null {
  const morceaux = [l.navigateur, l.systeme].filter((m): m is string => !!m);
  return morceaux.length ? morceaux.join(' · ') : null;
}

@Component({
  selector: 'app-journal-connexions',
  standalone: true,
  imports: [
    CommonModule, FormsModule, TranslatePipe, ChoixPersonneComponent,
    MatCardModule, MatFormFieldModule, MatInputModule, MatSelectModule,
    MatButtonModule, MatIconModule, MatCheckboxModule, MatProgressSpinnerModule,
  ],
  templateUrl: './journal-connexions.component.html',
  // Les memes tableaux et les memes filtres que le journal.
  styleUrl: './journal.component.scss',
})
export class JournalConnexionsComponent implements OnInit {
  private admin = inject(AdminService);
  private i18n = inject(I18nService);

  /** Depuis le detail d'une ligne du journal : « voir ses connexions ». */
  readonly personneInitiale = input<{ id: string; nom: string } | null>(null);

  readonly types = TYPES_CONNEXION;
  readonly appareil = appareilLisible;

  du = signal('');
  au = signal('');
  type = signal<TypeEvenementConnexionView | ''>('');
  idUtilisateur = signal('');
  nomUtilisateur = signal('');
  echecsSeulement = signal(false);
  page = signal(1);

  lignes = signal<ConnexionPlateformeView[]>([]);
  total = signal(0);
  totalPages = signal(0);
  chargement = signal(true);
  erreur = signal('');
  ouverte = signal<string | null>(null);

  ngOnInit(): void {
    const p = this.personneInitiale();
    if (p) {
      this.idUtilisateur.set(p.id);
      this.nomUtilisateur.set(p.nom);
    }
    this.rechercher();
  }

  estEchec(l: ConnexionPlateformeView): boolean {
    return l.type === 'ECHEC_AUTHENTIFICATION' || l.type === 'ECHEC_CODE';
  }

  basculer(id: string): void {
    this.ouverte.set(this.ouverte() === id ? null : id);
  }

  rechercher(page = 1): void {
    this.page.set(page);
    this.chargement.set(true);
    this.erreur.set('');
    this.ouverte.set(null);
    this.admin.rechercherConnexions(this.criteres()).subscribe({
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
    this.idUtilisateur.set('');
    this.nomUtilisateur.set('');
    this.echecsSeulement.set(false);
    this.rechercher();
  }

  private criteres(): FiltreConnexionsDto {
    return {
      du: this.du() || undefined,
      au: this.au() || undefined,
      type: this.type() || undefined,
      idUtilisateur: this.idUtilisateur() || undefined,
      echecsSeulement: this.echecsSeulement() || undefined,
      page: this.page(),
      limit: 50,
    };
  }
}
