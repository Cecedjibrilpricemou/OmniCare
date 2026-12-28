// shared/components/parametres-structure/groupes-parametres.ts — les cartes
// de la page « Parametres », fournies par chaque espace (lot A, 2026-12-15).
// A part du composant : les routes les fournissent sans le charger.
import { InjectionToken, inject } from '@angular/core';
import { map, of, type Observable } from 'rxjs';

import {
  parametresAssureur,
  parametresDirecteur,
  parametresPharmacie,
  type GroupeParametres,
} from '../../../core/navigation/parametres-structure';
import { DirecteurService } from '../../../core/services/directeur.service';
import { AuthService } from '../../../core/services/auth.service';

export const GROUPES_PARAMETRES = new InjectionToken<Observable<GroupeParametres[]>>('GROUPES_PARAMETRES');

/** Le directeur : les cartes suivent le type de son etablissement. */
export function groupesDirecteur(): Observable<GroupeParametres[]> {
  const securite = inject(AuthService).currentUser()?.codeApplicationPersonnelDisponible === true;
  return inject(DirecteurService).structure().pipe(map((s) => parametresDirecteur(s.type, s.hospitaliere, securite)));
}
export const groupesPharmacie = (): Observable<GroupeParametres[]> => of(parametresPharmacie());
export const groupesAssureur = (): Observable<GroupeParametres[]> => of(parametresAssureur());
