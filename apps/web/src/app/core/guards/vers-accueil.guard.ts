// core/guards/vers-accueil.guard.ts — la racine d'un espace sans page d'accueil.
//
// L'espace professionnel et le back-office n'ont pas de page publique : leur
// racine mene a la page d'arrivee du compte connecte, ou a la connexion.
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { accueilDuRole } from '../navigation/accueil-par-role';

export const versAccueilGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const accueil = auth.isAuthenticated() ? accueilDuRole(auth.userRole()) : undefined;
  return inject(Router).parseUrl(accueil ?? '/auth/login');
};
