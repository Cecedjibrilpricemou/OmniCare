// espaces/admin/routes.ts — le back-office (admin.omnicare.pariso.tech).
//
// L'administration de la plateforme, et rien d'autre : la connexion et les
// ecrans de features/admin. Aucune page publique, aucune inscription, aucun
// ecran de patient ou de professionnel : ils ne sont pas compiles ici
// (docs/V2-TROIS-ESPACES.md, sections 4 et 6).
//
// Trois ecrans de features/admin servent aussi le directeur d'etablissement
// (statistiques, export DHIS2, acces d'urgence) : il ne les ouvre pas ici. Il
// les retrouvera dans l'espace professionnel (etape 4).
import type { Routes } from '@angular/router';
import { rolesDeLEspace } from '@baobaoheath/shared-types';
import { authGuard } from '../../app/core/guards/auth.guard';
import { espaceGuard } from '../../app/core/guards/espace.guard';
import { roleGuard } from '../../app/core/guards/role.guard';

export const ROUTES_BACK_OFFICE: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'admin' },
  {
    path: 'auth',
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'login' },
      { path: 'login', loadComponent: () => import('../../app/features/auth/login/login.component').then((m) => m.LoginComponent) },
      { path: 'forgot-password', loadComponent: () => import('../../app/features/auth/forgot-password/forgot-password.component').then((m) => m.ForgotPasswordComponent) },
      { path: 'reset-password', loadComponent: () => import('../../app/features/auth/reset-password/reset-password.component').then((m) => m.ResetPasswordComponent) },
    ],
  },
  {
    path: 'admin',
    canActivate: [authGuard, espaceGuard, roleGuard],
    data: { roles: rolesDeLEspace('admin') },
    loadChildren: () => import('../../app/features/admin/admin.routes').then((m) => m.ADMIN_ROUTES),
  },
  {
    path: 'unauthorized',
    loadComponent: () => import('../../app/shared/components/unauthorized/unauthorized.component').then((m) => m.UnauthorizedComponent),
  },
  // Une adresse inconnue ramene a l'administration (ou a la connexion) :
  // le back-office n'a pas de page publique a montrer.
  { path: '**', redirectTo: 'admin' },
];
