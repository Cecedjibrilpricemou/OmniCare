// features/infirmier/infirmier.routes.ts — l'espace de l'infirmier.
import { Routes } from '@angular/router';

export const INFIRMIER_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../../shared/components/infirmier-layout/infirmier-layout.component').then(m => m.InfirmierLayoutComponent),
    children: [
      { path: '', redirectTo: 'patients', pathMatch: 'full' },
      { path: 'patients', loadComponent: () => import('./patients/patients.component').then(m => m.InfirmierPatientsComponent) },
      // Lot 7a (2026-12-04) : les patients hospitalises ; l'infirmier les installe.
      { path: 'hospitalisations', loadComponent: () => import('../../shared/components/hospitalisations/hospitalisations.component').then(m => m.HospitalisationsComponent) },
      // Lot 6b (2026-12-04) : le plan des lits ; l'infirmier fait le menage.
      { path: 'lits', loadComponent: () => import('../../shared/components/plan-lits/plan-lits.component').then(m => m.PlanLitsComponent) },
      { path: 'visites/:id', loadComponent: () => import('./visite/visite.component').then(m => m.InfirmierVisiteComponent) },
    ],
  },
];
