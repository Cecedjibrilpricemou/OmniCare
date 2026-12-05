// features/infirmier/infirmier.routes.ts — l'espace de l'infirmier.
import { Routes } from '@angular/router';

export const INFIRMIER_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../../shared/components/infirmier-layout/infirmier-layout.component').then(m => m.InfirmierLayoutComponent),
    children: [
      { path: '', redirectTo: 'patients', pathMatch: 'full' },
      // La messagerie interne de la structure (2026-12-05).
      {
        path: 'messagerie',
        loadComponent: () => import('../../shared/components/messagerie/messagerie.component').then(m => m.MessagerieComponent),
      },
      { path: 'patients', loadComponent: () => import('./patients/patients.component').then(m => m.InfirmierPatientsComponent) },
      // Lot 7a (2026-12-04) : les patients hospitalises ; l'infirmier les installe.
      { path: 'hospitalisations', loadComponent: () => import('../../shared/components/hospitalisations/hospitalisations.component').then(m => m.HospitalisationsComponent) },
      // Lot 8a (2026-12-06) : le plan de soins d'un patient hospitalise.
      { path: 'hospitalisations/:id/plan', loadComponent: () => import('../../shared/components/plan-soins/plan-soins.component').then(m => m.PlanSoinsComponent) },
      // Lot 8a : les soins a faire maintenant et en retard.
      { path: 'soins', loadComponent: () => import('../../shared/components/soins-a-faire/soins-a-faire.component').then(m => m.SoinsAFaireComponent) },
      // Lot 6b (2026-12-04) : le plan des lits ; l'infirmier fait le menage.
      { path: 'lits', loadComponent: () => import('../../shared/components/plan-lits/plan-lits.component').then(m => m.PlanLitsComponent) },
      { path: 'visites/:id', loadComponent: () => import('./visite/visite.component').then(m => m.InfirmierVisiteComponent) },
    ],
  },
];
