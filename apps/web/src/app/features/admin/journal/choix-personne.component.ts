// features/admin/journal/choix-personne.component.ts
//
// S7c : choisir une personne par son nom ou son e-mail, plutot que de coller
// son identifiant technique.
//
// La recherche passe par la liste des comptes de l'administration
// (`/comptes?q=`), qui exclut les patients : pour eux, la page a deja le
// filtre « patient concerne ». Quelques lettres suffisent ; la liste se tait
// en dessous de deux, pour ne pas balayer tous les comptes a chaque frappe.
import { Component, OnDestroy, inject, model, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import type { CompteView } from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

/** Le delai entre la derniere frappe et la recherche. */
export const DELAI_RECHERCHE_MS = 300;

@Component({
  selector: 'app-choix-personne',
  standalone: true,
  imports: [FormsModule, MatFormFieldModule, MatInputModule, MatButtonModule, TranslatePipe],
  template: `
    @if (idUtilisateur()) {
      <div class="choix-personne__choisie" data-role="personne-choisie">
        <span class="choix-personne__etiquette">{{ 'ADMIN.JOURNAL.PERSONNE' | translate }}</span>
        <strong>{{ nom() || idUtilisateur() }}</strong>
        <button matButton type="button" data-action="retirer-personne" (click)="retirer()">
          {{ 'ADMIN.JOURNAL.PERSONNE_RETIRER' | translate }}
        </button>
      </div>
    } @else {
      <mat-form-field appearance="outline" class="choix-personne__champ">
        <mat-label>{{ 'ADMIN.JOURNAL.PERSONNE' | translate }}</mat-label>
        <input matInput data-role="recherche-personne" autocomplete="off"
               [placeholder]="'ADMIN.JOURNAL.PERSONNE_AIDE' | translate"
               [ngModel]="texte()" (ngModelChange)="saisir($event)" />
      </mat-form-field>
      @if (texte().trim().length >= 2) {
        <ul class="choix-personne__liste" role="listbox" [attr.aria-label]="'ADMIN.JOURNAL.PERSONNE' | translate">
          @if (recherche()) {
            <li class="choix-personne__info">{{ 'COMMON.LOADING' | translate }}</li>
          } @else {
            @for (c of resultats(); track c.id) {
              <li role="option" aria-selected="false">
                <button type="button" class="choix-personne__option" data-action="choisir-personne" (click)="choisir(c)">
                  <strong>{{ c.prenom }} {{ c.nom }}</strong>
                  <span>{{ 'ROLE.' + c.role | translate }}@if (c.email) { · {{ c.email }} }</span>
                </button>
              </li>
            } @empty {
              <li class="choix-personne__info">{{ 'ADMIN.JOURNAL.PERSONNE_AUCUNE' | translate }}</li>
            }
          }
        </ul>
      }
    }
  `,
  styles: [`
    :host { display: block; position: relative; }
    .choix-personne__champ { width: 100%; }
    .choix-personne__choisie {
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      min-height: 56px; padding: 4px 12px;
      border: 1px solid var(--bb-border-light); border-radius: 8px;
    }
    .choix-personne__etiquette { font-size: 12px; color: var(--bb-text-muted); }
    .choix-personne__liste {
      list-style: none; margin: -16px 0 8px; padding: 4px 0;
      border: 1px solid var(--bb-border-light); border-radius: 8px;
      background: var(--bb-surface-card); max-height: 260px; overflow-y: auto;
    }
    .choix-personne__option {
      display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
      width: 100%; padding: 8px 12px; border: 0; background: none; cursor: pointer;
      text-align: left; font: inherit; color: inherit;
    }
    .choix-personne__option:hover, .choix-personne__option:focus-visible {
      background: var(--bb-surface-1); outline: none;
    }
    .choix-personne__option span { font-size: 12px; color: var(--bb-text-muted); }
    .choix-personne__info { padding: 8px 12px; font-size: 13px; color: var(--bb-text-muted); }
  `],
})
export class ChoixPersonneComponent implements OnDestroy {
  private admin = inject(AdminService);

  /** L'identifiant retenu, vide quand personne n'est choisi. */
  readonly idUtilisateur = model('');
  /** Le nom affiche a la place de l'identifiant. */
  readonly nom = model('');

  readonly texte = signal('');
  readonly resultats = signal<CompteView[]>([]);
  readonly recherche = signal(false);

  private minuteur: ReturnType<typeof setTimeout> | null = null;
  /** Seule la reponse a la derniere frappe compte : une reponse lente ne remplace pas une plus recente. */
  private numero = 0;

  saisir(valeur: string): void {
    this.texte.set(valeur);
    if (this.minuteur) clearTimeout(this.minuteur);
    const q = valeur.trim();
    if (q.length < 2) {
      this.resultats.set([]);
      this.recherche.set(false);
      return;
    }
    this.recherche.set(true);
    this.minuteur = setTimeout(() => this.chercher(q), DELAI_RECHERCHE_MS);
  }

  private chercher(q: string): void {
    const numero = ++this.numero;
    this.admin.rechercherComptes({ q, limit: 8 }).subscribe({
      next: (r) => {
        if (numero !== this.numero) return;
        this.resultats.set(r.data?.comptes ?? []);
        this.recherche.set(false);
      },
      error: () => {
        if (numero !== this.numero) return;
        this.resultats.set([]);
        this.recherche.set(false);
      },
    });
  }

  choisir(c: CompteView): void {
    this.idUtilisateur.set(c.id);
    this.nom.set(`${c.prenom} ${c.nom}`);
    this.texte.set('');
    this.resultats.set([]);
  }

  retirer(): void {
    this.idUtilisateur.set('');
    this.nom.set('');
  }

  ngOnDestroy(): void {
    if (this.minuteur) clearTimeout(this.minuteur);
  }
}
