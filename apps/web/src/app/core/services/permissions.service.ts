// core/services/permissions.service.ts — ce que peut le compte connecte : son
// metier propre a l'etablissement, s'il en a un, et ses permissions
// (2026-12-04).
//
// **L'ecran n'est pas la garde** : il cache ce qui n'est pas permis pour ne pas
// proposer un bouton qui echouerait. Le serveur, lui, verifie a chaque requete.
import { Injectable, inject, signal } from '@angular/core';
import type { ApiResponse, CodePermission, MesPermissionsView } from '@baobaoheath/shared-types';
import { ApiService } from './api.service';

@Injectable({ providedIn: 'root' })
export class PermissionsService {
  private readonly api = inject(ApiService);
  private charge = false;

  /** null tant que rien n'est lu, ou pour un compte sans metier : tout son role. */
  readonly permissions = signal<CodePermission[] | null>(null);
  readonly metier = signal<{ id: string; nom: string } | null>(null);

  /** Lit une fois les permissions du compte connecte. */
  charger(): void {
    if (this.charge) return;
    this.charge = true;
    this.api.get<ApiResponse<MesPermissionsView>>('/metiers/moi').subscribe({
      next: (r) => { this.permissions.set(r.data?.permissions ?? null); this.metier.set(r.data?.metier ?? null); },
      // En cas d'echec, on n'enleve rien : le serveur refusera ce qui n'est pas permis.
      error: () => { this.charge = false; },
    });
  }

  /** Sans metier, tout ce que permet le role ; avec un metier, ce qu'il a coche. */
  peut(code: CodePermission): boolean {
    const p = this.permissions();
    return p === null || p.includes(code);
  }
}
