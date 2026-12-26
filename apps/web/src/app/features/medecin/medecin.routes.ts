// features/medecin/medecin.routes.ts
import { Routes } from '@angular/router';

export const MEDECIN_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../../shared/components/medecin-layout/medecin-layout.component')
        .then(m => m.MedecinLayoutComponent),
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./dashboard/dashboard.component').then(m => m.MedecinDashboardComponent)
      },
      {
        path: 'consultations',
        loadComponent: () =>
          import('./consultations/consultations.component').then(m => m.MedecinConsultationsComponent)
      },
      // **Le meme ecran que l'ASC, pas une copie.** Ses constantes, son
      // diagnostic et son ordonnance ne dependent d'aucun service propre a
      // l'ASC, et l'API ouvre ces trois endpoints au medecin. Le composant
      // s'adapte au role appelant plutot que d'exister en double.
      {
        path: 'consultations/:id',
        loadComponent: () =>
          import('../asc/consultation-detail/consultation-detail.component')
            .then(m => m.ConsultationDetailComponent)
      },
      {
        path: 'dossier/:id',
        loadComponent: () =>
          import('./dossier/dossier.component').then(m => m.DossierComponent)
      },
      {
        path: 'resultats',
        loadComponent: () =>
          import('./resultats/resultats.component').then(m => m.ResultatsComponent)
      },
      {
        path: 'demandes',
        loadComponent: () =>
          import('./demandes/demandes.component').then(m => m.DemandesComponent)
      },
      {
        path: 'agenda',
        loadComponent: () =>
          import('./agenda/agenda.component').then(m => m.AgendaComponent)
      },
      {
        path: 'bris-de-glace',
        loadComponent: () =>
          import('./bris-de-glace/bris-de-glace.component').then(m => m.BrisDeGlaceComponent)
      },
      {
        path: 'orientations',
        loadComponent: () =>
          import('./orientations/orientations.component').then(m => m.OrientationsComponent)
      },
      {
        path: 'referencements',
        loadComponent: () =>
          import('./referencements/referencements.component').then(m => m.MedecinReferencementsComponent)
      },
      // Lot 2 (2026-12-05) : la messagerie commune au personnel de la structure.
      { path: 'messagerie', loadComponent: () => import('../../shared/components/messagerie/messagerie.component').then(m => m.MessagerieComponent) },
      // Lot 7a (2026-12-04) : ses patients hospitalises ; il decide leur sortie.
      { path: 'hospitalisations', loadComponent: () => import('../../shared/components/hospitalisations/hospitalisations.component').then(m => m.HospitalisationsComponent) },
      // Lot 8a (2026-12-06) : le plan de soins d'un patient hospitalise.
      { path: 'hospitalisations/:id/plan', loadComponent: () => import('../../shared/components/plan-soins/plan-soins.component').then(m => m.PlanSoinsComponent) },
      // Lot 6b (2026-12-04) : le plan des lits de son etablissement, sans prix.
      { path: 'maternite', loadComponent: () => import('./maternite/maternite.component').then(m => m.MaterniteComponent) },
      { path: 'maternite/:id', loadComponent: () => import('./maternite/maternite-dossier.component').then(m => m.MaterniteDossierComponent) },
      { path: 'lits', loadComponent: () => import('../../shared/components/plan-lits/plan-lits.component').then(m => m.PlanLitsComponent) }
    ]
  }
];
