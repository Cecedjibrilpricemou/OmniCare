// features/pharmacien/equipes — les heures des equipes de jour et de nuit de
// l'officine, sur leur page (lot A, 2026-12-15).
//
// Le meme reglage que celui de la page « Equipe » : la page Parametres y
// mene directement. Le titulaire les fixe ; l'API refuse les autres.
import { Component, inject } from '@angular/core';

import { PharmacienService } from '../../../core/services/pharmacien.service';
import { HeuresEquipesComponent, type SourceHeuresEquipes } from '../../../shared/components/heures-equipes/heures-equipes.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-heures-equipes-officine',
  standalone: true,
  imports: [HeuresEquipesComponent, TranslatePipe],
  template: `
    <header class="bb-page-head">
      <div class="bb-page-head__text">
        <span class="bb-page-head__tag"><i class="pi pi-moon" aria-hidden="true"></i> {{ 'PARAMETRES.TAG' | translate }}</span>
        <h1 class="bb-page-head__title">{{ 'PARAMETRES.CARTE_EQUIPES' | translate }}</h1>
        <p class="bb-page-head__sub">{{ 'PARAMETRES.DESC_EQUIPES' | translate }}</p>
      </div>
    </header>
    <app-heures-equipes [source]="source" />
  `,
})
export class HeuresEquipesOfficineComponent {
  private readonly pharmacien = inject(PharmacienService);

  readonly source: SourceHeuresEquipes = {
    lire: () => this.pharmacien.equipesOfficine(),
    ecrire: (dto) => this.pharmacien.enregistrerEquipesOfficine(dto),
  };
}
