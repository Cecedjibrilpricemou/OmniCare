// features/hopital/hopital.routes.ts — espace Accueil hopital (P1, EF-03)
import { Routes } from '@angular/router';
import { roleGuard } from '../../core/guards/role.guard';
import { RACINE_LABO } from '../../core/navigation/racines';
import { PAGES_DIRECTEUR_ETABLISSEMENT } from '../admin-structure/pages-directeur.routes';

export const HOPITAL_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../../shared/components/hopital-layout/hopital-layout.component').then(m => m.HopitalLayoutComponent),
    children: [
      { path: '', redirectTo: 'tableau-de-bord', pathMatch: 'full' },
      { path: 'tableau-de-bord', loadComponent: () => import('./tableau-de-bord/tableau-de-bord.component').then(m => m.TableauDeBordComponent) },
      { path: 'admission', loadComponent: () => import('./admission/admission.component').then(m => m.AdmissionComponent) },
      {
        path: 'demandes',
        loadComponent: () =>
          import('./demandes/demandes.component').then(m => m.DemandesComponent)
      },
      // Lot T2 (2026-12-11) : les demandes de consultation en ligne.
      {
        path: 'teleconsultations',
        loadComponent: () =>
          import('./teleconsultations/teleconsultations.component').then(m => m.TeleconsultationsComponent)
      },
      {
        path: 'presences',
        loadComponent: () =>
          import('./presences/presences.component').then(m => m.PresencesComponent)
      },
      { path: 'identites', loadComponent: () => import('./identites/identites.component').then(m => m.IdentitesComponent) },
      { path: 'episodes', loadComponent: () => import('./episodes/episodes.component').then(m => m.EpisodesComponent) },
      { path: 'episodes/:id', loadComponent: () => import('./episode-detail/episode-detail.component').then(m => m.EpisodeDetailComponent) },
      { path: 'alertes', loadComponent: () => import('./alertes/alertes.component').then(m => m.AlertesComponent) },
      // L'argent des cliniques, lot 3 (2026-12-02) : la caisse, pour le caissier et l'accueil.
      {
        path: 'caisse', canActivate: [roleGuard], data: { roles: ['CAISSIER', 'AGENT_ACCUEIL'] },
        loadComponent: () => import('./caisse/caisse.component').then(m => m.CaisseComponent),
      },
      // Lot 7a (2026-12-04) : les patients hospitalises.
      {
        path: 'hospitalisations', canActivate: [roleGuard], data: { roles: ['AGENT_ACCUEIL', 'ADMIN_STRUCTURE', 'CAISSIER'] },
        loadComponent: () => import('../../shared/components/hospitalisations/hospitalisations.component').then(m => m.HospitalisationsComponent),
      },
      // Lot 6b (2026-12-04) : le plan des lits, pour l'accueil et le directeur.
      {
        path: 'plan-lits', canActivate: [roleGuard], data: { roles: ['AGENT_ACCUEIL', 'ADMIN_STRUCTURE'] },
        loadComponent: () => import('../../shared/components/plan-lits/plan-lits.component').then(m => m.PlanLitsComponent),
      },
      // La messagerie interne de la structure (2026-12-05).
      {
        path: 'messagerie', canActivate: [roleGuard], data: { roles: ['ADMIN_STRUCTURE', 'AGENT_ACCUEIL', 'CAISSIER'] },
        loadComponent: () => import('../../shared/components/messagerie/messagerie.component').then(m => m.MessagerieComponent),
      },
      // ── Le directeur : ses menus de gestion, dans cet espace ──────────
      ...PAGES_DIRECTEUR_ETABLISSEMENT,
      // Le laboratoire de l'etablissement, suivi par son directeur sans
      // changer d'espace. L'API lui retire toute valeur d'analyse.
      // Lot O1 (2026-12-05) : l'accueil y voit aussi les demandes recues, pour
      // les confier a un laborantin. Il n'en lit pas les valeurs non plus.
      {
        path: 'laboratoire',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_STRUCTURE', 'AGENT_ACCUEIL'] },
        providers: [{ provide: RACINE_LABO, useValue: '/hopital/laboratoire' }],
        children: [
          { path: '', redirectTo: 'tableau-de-bord', pathMatch: 'full' },
          { path: 'tableau-de-bord', loadComponent: () => import('../laboratoire/tableau-de-bord/tableau-de-bord.component').then(m => m.LaboTableauDeBordComponent) },
          // Le plateau technique se declare par le directeur, pas par l'accueil.
          { path: 'plateau-technique', canActivate: [roleGuard], data: { roles: ['ADMIN_STRUCTURE'] }, loadComponent: () => import('../laboratoire/plateau/plateau.component').then(m => m.LaboPlateauComponent) },
          { path: 'demandes', loadComponent: () => import('../laboratoire/demandes/demandes.component').then(m => m.LaboDemandesComponent) },
          { path: 'demandes/:id', loadComponent: () => import('../laboratoire/demande-detail/demande-detail.component').then(m => m.LaboDemandeDetailComponent) },
        ],
      },
    ]
  }
];
