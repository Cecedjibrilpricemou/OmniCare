// core/guards/delegation.guard.ts — les pages de gestion (finances, tarifs,
// chambres) : l'administrateur, ou un compte dont le metier a recu la
// delegation (lot M-b, 2026-12-05). `data.delegation` nomme la permission.
//
// La garde evite d'ouvrir une page qui echouerait ; le serveur, lui, verifie
// chaque requete.
import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';
import type { CodePermission } from '@baobaoheath/shared-types';

import { AuthService } from '../services/auth.service';
import { PermissionsService } from '../services/permissions.service';
import { accueilDuRole } from '../navigation/accueil-par-role';

export const delegationGuard: CanActivateFn = (route: ActivatedRouteSnapshot) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const permissions = inject(PermissionsService);
  const code = route.data?.['delegation'] as CodePermission | undefined;
  const role = auth.userRole();
  if (!code || role === 'ADMIN_STRUCTURE') return true;
  return permissions.lire().pipe(
    map((p) => (p?.permissions?.includes(code) ? true : router.parseUrl(accueilDuRole(role) ?? '/unauthorized'))),
  );
};
