// features/admin-structure/equipes — les heures des equipes de jour et de
// nuit de l'etablissement, sur leur page (lot A, 2026-12-15).
//
// Elles se reglaient seulement en haut de la page des hospitalisations, ou
// le directeur ne les cherchait pas. Le reglage est le meme : la releve des
// soins et l'argent de chaque equipe (Finances) suivent ces heures.
import { Component } from '@angular/core';

import { EquipesSoinsComponent } from '../../../shared/components/releve/equipes-soins.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-heures-equipes-structure',
  standalone: true,
  imports: [EquipesSoinsComponent, TranslatePipe],
  template: `
    <header class="bb-page-head">
      <div class="bb-page-head__text">
        <span class="bb-page-head__tag"><i class="pi pi-moon" aria-hidden="true"></i> {{ 'PARAMETRES.TAG' | translate }}</span>
        <h1 class="bb-page-head__title">{{ 'PARAMETRES.CARTE_EQUIPES' | translate }}</h1>
        <p class="bb-page-head__sub">{{ 'PARAMETRES.DESC_EQUIPES' | translate }}</p>
      </div>
    </header>
    <app-equipes-soins />
  `,
})
export class HeuresEquipesStructureComponent {}
