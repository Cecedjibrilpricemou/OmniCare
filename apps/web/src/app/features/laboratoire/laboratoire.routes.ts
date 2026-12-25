// features/laboratoire/laboratoire.routes.ts — espace Laboratoire (P2, EF-04)
import { Routes } from '@angular/router';
import { PAGES_DIRECTEUR } from '../admin-structure/pages-directeur.routes';
import { roleGuard } from '../../core/guards/role.guard';

/** Les ecrans du plateau : le laborantin et le directeur, pas le caissier. */
const LABO = { canActivate: [roleGuard], data: { roles: ['TECHNICIEN_LABO', 'ADMIN_STRUCTURE'] } };

export const LABORATOIRE_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../../shared/components/labo-layout/labo-layout.component').then(m => m.LaboLayoutComponent),
    children: [
      { path: '', redirectTo: 'tableau-de-bord', pathMatch: 'full' },
      { path: 'tableau-de-bord', ...LABO, loadComponent: () => import('./tableau-de-bord/tableau-de-bord.component').then(m => m.LaboTableauDeBordComponent) },
      { path: 'plateau-technique', ...LABO, loadComponent: () => import('./plateau/plateau.component').then(m => m.LaboPlateauComponent) },
      { path: 'demandes', ...LABO, loadComponent: () => import('./demandes/demandes.component').then(m => m.LaboDemandesComponent) },
      // A1 (suite, 2026-12-25) : saisir l'ordonnance papier d'un patient.
      { path: 'ordonnance-papier', ...LABO, loadComponent: () => import('./ordonnance-papier/ordonnance-papier.component').then(m => m.LaboOrdonnancePapierComponent) },
      { path: 'demandes/:id', ...LABO, loadComponent: () => import('./demande-detail/demande-detail.component').then(m => m.LaboDemandeDetailComponent) },
      // A1a (2026-12-16) : la caisse du laboratoire autonome. Le laborantin et
      // le directeur encaissent aussi ; un compte caissier peut etre cree.
      {
        path: 'caisse', canActivate: [roleGuard], data: { roles: ['CAISSIER', 'TECHNICIEN_LABO', 'ADMIN_STRUCTURE'] },
        loadComponent: () => import('../hopital/caisse/caisse.component').then(m => m.CaisseComponent),
      },
      // Ses regles : payer avant ou apres le prelevement, les modes, la remise.
      {
        path: 'regles-caisse', canActivate: [roleGuard], data: { roles: ['ADMIN_STRUCTURE'] },
        loadComponent: () => import('../admin-structure/regles-caisse/regles-caisse.component').then(m => m.ReglesCaisseComponent),
      },
      // La messagerie interne de la structure (2026-12-05).
      {
        path: 'messagerie',
        loadComponent: () => import('../../shared/components/messagerie/messagerie.component').then(m => m.MessagerieComponent),
      },
      // ── Le directeur du laboratoire : ses menus de gestion, ici ───────
      ...PAGES_DIRECTEUR,
    ]
  }
];
