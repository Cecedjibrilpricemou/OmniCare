// shared/components/parametres-structure — la page « Parametres » d'une
// structure (lot A, 2026-12-15).
//
// Une seule page pour tous les espaces : clinique, hopital, centre, poste,
// laboratoire, pharmacie, assureur. Seules les cartes changent ; chaque
// espace les fournit par GROUPES_PARAMETRES. Une carte mene a une page qui
// existait deja : rien n'est regle ici, on y trouve seulement tout au meme
// endroit.
import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';

import type { GroupeParametres } from '../../../core/navigation/parametres-structure';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { GROUPES_PARAMETRES } from './groupes-parametres';

@Component({
  selector: 'app-parametres-structure',
  standalone: true,
  imports: [RouterLink, TranslatePipe],
  templateUrl: './parametres-structure.component.html',
  styleUrl: './parametres-structure.component.scss',
})
export class ParametresStructureComponent {
  readonly groupes = toSignal(inject(GROUPES_PARAMETRES), { initialValue: [] as GroupeParametres[] });
}
