// shared/components/repartition-analyses/repartition-analyses-dialog.component.ts
// Repartir une prescription entre deux laboratoires de la plateforme
// (2026-11-23).
//
// Le cas : a Donka, le laboratoire de l'hopital ne fait pas un des examens
// coches. Avant, la demande partait quand meme, entiere, vers Donka. Ici le
// prescripteur choisit, pour les examens manquants, un autre laboratoire de la
// plateforme - les partenaires declares par l'etablissement viennent en tete -
// et Donka garde les autres. Il peut aussi tout envoyer a Donka, comme avant.
//
// Partage par les deux ecrans qui prescrivent : le dossier du medecin et le
// detail d'episode de l'accueil.
import { Component, computed, inject, signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { ChoixLaboratoire, ChoixLaboratoireComponent } from '../choix-laboratoire/choix-laboratoire.component';
import { TranslatePipe } from '../../pipes/translate.pipe';

export interface RepartitionAnalysesData {
  /** Le laboratoire choisi d'abord, qui ne fait pas tout. */
  labo: ChoixLaboratoire;
  /** Tous les examens coches. */
  idsExamens: string[];
}

export type ResultatRepartition =
  | { mode: 'repartir'; autre: ChoixLaboratoire }
  | { mode: 'tout' };

/** Un envoi : un laboratoire, ses examens. */
export interface EnvoiAnalyses { idLaboratoire: string; idsExamens: string[] }

/**
 * Les envois qui decoulent du choix. Le premier laboratoire garde ce qu'il
 * sait faire ; l'autre recoit le reste. Un envoi vide est ecarte : si le
 * premier ne fait aucun des examens, tout part vers l'autre.
 */
export function envoisPour(idsExamens: string[], labo: ChoixLaboratoire, resultat: ResultatRepartition): EnvoiAnalyses[] {
  if (resultat.mode === 'tout') return [{ idLaboratoire: labo.id, idsExamens }];
  const manquants = new Set(labo.nonCouverts.map((e) => e.id));
  return [
    { idLaboratoire: labo.id, idsExamens: idsExamens.filter((id) => !manquants.has(id)) },
    { idLaboratoire: resultat.autre.id, idsExamens: idsExamens.filter((id) => manquants.has(id)) },
  ].filter((e) => e.idsExamens.length > 0);
}

@Component({
  selector: 'app-repartition-analyses-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, ChoixLaboratoireComponent, TranslatePipe],
  templateUrl: './repartition-analyses-dialog.component.html',
  styleUrl: './repartition-analyses-dialog.component.scss',
})
export class RepartitionAnalysesDialogComponent {
  readonly data = inject<RepartitionAnalysesData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<RepartitionAnalysesDialogComponent, ResultatRepartition>);

  readonly manquants = this.data.labo.nonCouverts;
  readonly idsManquants = this.manquants.map((e) => e.id);
  /** Ce que le premier laboratoire garde. */
  readonly restent = this.data.idsExamens.length - this.manquants.length;

  readonly autre = signal<ChoixLaboratoire | null>(null);
  /** Choisir le meme laboratoire ne repartit rien. */
  readonly memeLabo = computed(() => this.autre()?.id === this.data.labo.id);
  readonly valide = computed(() => !!this.autre() && !this.memeLabo());

  libelles(examens: { libelle: string }[]): string {
    return examens.map((e) => e.libelle).join(', ');
  }

  repartir(): void {
    const autre = this.autre();
    if (autre && this.valide()) this.ref.close({ mode: 'repartir', autre });
  }

  toutEnvoyer(): void { this.ref.close({ mode: 'tout' }); }
  annuler(): void { this.ref.close(); }
}
