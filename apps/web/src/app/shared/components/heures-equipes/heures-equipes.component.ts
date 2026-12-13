// shared/components/heures-equipes — les heures des equipes de jour et de nuit
// d'une pharmacie (2026-12-05). Le meme composant sert au titulaire, qui les
// fixe (pharmacie independante ou rattachee, 2026-12-13), et a
// l'administrateur d'une clinique, qui les lit pour chacune de ses
// pharmacies : seule la source change. Sans droit de modifier, il dit que le
// titulaire fixe les heures.
import { Component, OnInit, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { Observable } from 'rxjs';
import type { ApiResponse, EquipeSoins, EquipesOfficineView, EquipesSoinsDto, HorodatageApi } from '@baobaoheath/shared-types';

import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

export interface SourceHeuresEquipes {
  lire(): Observable<ApiResponse<EquipesOfficineView>>;
  /** Absente quand on ne fait que lire (l'administrateur de la clinique). */
  ecrire?(dto: EquipesSoinsDto): Observable<ApiResponse<EquipesOfficineView>>;
}

@Component({
  selector: 'app-heures-equipes',
  standalone: true,
  imports: [FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './heures-equipes.component.html',
  styleUrl: '../releve/releve.scss',
})
export class HeuresEquipesComponent implements OnInit {
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly source = input.required<SourceHeuresEquipes>();
  /** Un titre propre (le nom de la pharmacie, cote clinique). */
  readonly titre = input<string | null>(null);

  readonly vue = signal<EquipesOfficineView | null>(null);
  readonly debutJour = signal<number | null>(7);
  readonly debutNuit = signal<number | null>(19);
  readonly enCours = signal(false);

  ngOnInit(): void {
    this.source().lire().subscribe({ next: (r) => this.afficher(r.data), error: () => undefined });
  }

  private afficher(v: EquipesOfficineView | undefined): void {
    if (!v) return;
    this.vue.set(v);
    this.debutJour.set(v.debutJour);
    this.debutNuit.set(v.debutNuit);
  }

  /** Heure de Conakry, qui est UTC. */
  heure(iso: HorodatageApi): number {
    return new Date(iso).getUTCHours();
  }

  libelle(equipe: EquipeSoins): string {
    return this.i18n.t(`RELEVE.EQUIPE_${equipe}`);
  }

  valide(): boolean {
    const j = this.debutJour(), n = this.debutNuit();
    return j !== null && n !== null && Number.isInteger(j) && Number.isInteger(n) && j >= 0 && n <= 23 && j < n;
  }

  enregistrer(): void {
    const source = this.source();
    if (!source.ecrire || !this.valide() || this.enCours()) return;
    this.enCours.set(true);
    source.ecrire({ debutJour: this.debutJour()!, debutNuit: this.debutNuit()! }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.afficher(r.data);
        this.toastr.success(this.i18n.t('EQUIPES_OFFICINE.ENREGISTREES'));
      },
      error: (e: { error?: { error?: string } }) => {
        this.enCours.set(false);
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
