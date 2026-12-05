// core/services/permissions.service.ts — ce que peut le compte connecte : son
// metier propre a l'etablissement, s'il en a un, et ses permissions
// (2026-12-04, delegations et perimetre le 2026-12-05).
//
// **L'ecran n'est pas la garde** : il cache ce qui n'est pas permis pour ne pas
// proposer un bouton qui echouerait. Le serveur, lui, verifie a chaque requete.
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';
import type { ApiResponse, CodePermission, MesPermissionsView, TypeStructure } from '@baobaoheath/shared-types';
import { ApiService } from './api.service';

@Injectable({ providedIn: 'root' })
export class PermissionsService {
  private readonly api = inject(ApiService);
  private lecture$: Observable<MesPermissionsView | null> | null = null;

  /** null tant que rien n'est lu, ou pour un compte sans metier : tout son role. */
  readonly permissions = signal<CodePermission[] | null>(null);
  readonly metier = signal<{ id: string; nom: string } | null>(null);
  /** Le type de la structure du compte (2026-12-05) : un laboratoire n'a pas les menus d'un hopital. */
  readonly typeStructure = signal<TypeStructure | null>(null);

  /** Lit une fois les permissions du compte connecte. */
  charger(): void {
    this.lire().subscribe();
  }

  /** La lecture, partagee : la garde de route et les menus attendent la meme reponse. */
  lire(): Observable<MesPermissionsView | null> {
    if (!this.lecture$) {
      this.lecture$ = this.api.get<ApiResponse<MesPermissionsView>>('/metiers/moi').pipe(
        map((r) => {
          this.permissions.set(r.data?.permissions ?? null);
          this.metier.set(r.data?.metier ?? null);
          this.typeStructure.set(r.data?.typeStructure ?? null);
          return r.data ?? null;
        }),
        // En cas d'echec, on n'enleve rien : le serveur refusera ce qui n'est pas permis.
        catchError(() => { this.lecture$ = null; return of(null); }),
        shareReplay(1),
      );
    }
    return this.lecture$;
  }

  /** Sans metier, tout ce que permet le role ; avec un metier, ce qu'il a coche. */
  peut(code: CodePermission): boolean {
    const p = this.permissions();
    return p === null || p.includes(code);
  }

  /**
   * Une delegation de l'administrateur (finances, tarifs, chambres) : elle
   * ajoute un droit, donc seulement si le metier l'a recue.
   */
  aLaDelegation(code: CodePermission): boolean {
    return this.permissions()?.includes(code) ?? false;
  }
}
