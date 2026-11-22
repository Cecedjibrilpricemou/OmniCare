// espaces/pro/routes.ts — l'espace professionnel (pro.omnicare.pariso.tech).
//
// Les structures et leur personnel, les compagnies d'assurance et les
// livreurs : les memes ecrans qu'en V1, aux memes adresses, et rien d'autre.
// Aucune page publique, aucune inscription, aucun ecran de patient ni
// d'administration de la plateforme (docs/V2-TROIS-ESPACES.md, sections 3 et 4).
//
// **Les trois ecrans d'administration ouverts au directeur en V1**
// (statistiques, export DHIS2, acces d'urgence) ne sont pas repris ici : son
// menu n'y menait pas, et l'API ne limite pas encore a son etablissement ce
// qu'ils montrent - les acces d'urgence de toute la plateforme, noms des
// patients compris. Ils viendront une fois ce perimetre corrige cote API.
//
// Chaque route garde les roles qu'elle a en V1. La garde d'espace passe
// d'abord : un patient ou un administrateur de la plateforme est deconnecte
// avec un message, au lieu d'etre renvoye vers une page qui n'existe pas ici.
import type { Routes } from '@angular/router';
import { authGuard } from '../../app/core/guards/auth.guard';
import { espaceGuard } from '../../app/core/guards/espace.guard';
import { roleGuard } from '../../app/core/guards/role.guard';
import { versAccueilGuard } from '../../app/core/guards/vers-accueil.guard';
import { ancienneAdresseDirecteurGuard, espaceDirecteurGuard } from '../../app/core/guards/directeur.guard';

const garde = [authGuard, espaceGuard, roleGuard];

export const ROUTES_ESPACE_PRO: Routes = [
  // Pas de page d'accueil publique : la page d'arrivee du compte, ou la connexion.
  { path: '', pathMatch: 'full', canActivate: [versAccueilGuard], children: [] },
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
    path: 'asc',
    canActivate: garde,
    data: { roles: ['ASC', 'ASC_SUPERVISOR'] },
    loadChildren: () => import('../../app/features/asc/asc.routes').then((m) => m.ASC_ROUTES),
  },
  {
    path: 'medecin',
    canActivate: garde,
    data: { roles: ['MEDECIN', 'SAGE_FEMME'] },
    loadChildren: () => import('../../app/features/medecin/medecin.routes').then((m) => m.MEDECIN_ROUTES),
  },
  {
    path: 'pharmacien',
    canActivate: garde,
    data: { roles: ['PHARMACIEN'] },
    loadChildren: () => import('../../app/features/pharmacien/pharmacien.routes').then((m) => m.PHARMACIEN_ROUTES),
  },
  {
    // L'etablissement : son accueil, et son directeur avec ses menus de gestion.
    path: 'hopital',
    canActivate: [...garde, espaceDirecteurGuard('/hopital')],
    data: { roles: ['AGENT_ACCUEIL', 'ADMIN_STRUCTURE'] },
    loadChildren: () => import('../../app/features/hopital/hopital.routes').then((m) => m.HOPITAL_ROUTES),
  },
  {
    path: 'infirmier',
    canActivate: garde,
    data: { roles: ['INFIRMIER'] },
    loadChildren: () => import('../../app/features/infirmier/infirmier.routes').then((m) => m.INFIRMIER_ROUTES),
  },
  {
    // Un laboratoire : ses techniciens, et son directeur.
    path: 'laboratoire',
    canActivate: [...garde, espaceDirecteurGuard('/laboratoire')],
    data: { roles: ['TECHNICIEN_LABO', 'ADMIN_STRUCTURE'] },
    loadChildren: () => import('../../app/features/laboratoire/laboratoire.routes').then((m) => m.LABORATOIRE_ROUTES),
  },
  {
    // Les anciennes adresses du directeur menent a l'ecran equivalent.
    path: 'admin-structure',
    canActivate: [...garde, ancienneAdresseDirecteurGuard],
    data: { roles: ['ADMIN_STRUCTURE'] },
    children: [{ path: '**', children: [] }],
  },
  {
    path: 'assureur',
    canActivate: garde,
    data: { roles: ['ASSUREUR'] },
    loadChildren: () => import('../../app/features/assureur/assureur.routes').then((m) => m.ASSUREUR_ROUTES),
  },
  {
    path: 'livreur',
    canActivate: garde,
    data: { roles: ['LIVREUR'] },
    loadChildren: () => import('../../app/features/livreur/livreur.routes').then((m) => m.LIVREUR_ROUTES),
  },
  {
    path: 'unauthorized',
    loadComponent: () => import('../../app/shared/components/unauthorized/unauthorized.component').then((m) => m.UnauthorizedComponent),
  },
  // Une adresse inconnue ramene a la page d'arrivee, ou a la connexion.
  { path: '**', canActivate: [versAccueilGuard], children: [] },
];
