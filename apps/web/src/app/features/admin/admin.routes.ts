import { Routes } from '@angular/router';
import { roleGuard } from '../../core/guards/role.guard';

export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../../shared/components/admin-layout/admin-layout.component')
        .then(m => m.AdminLayoutComponent),
    children: [
      { path: '', redirectTo: 'analytics', pathMatch: 'full' },
      {
        path: 'analytics',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./analytics/analytics.component').then(m => m.AnalyticsComponent)
      },
      {
        path: 'structures',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./structures/structures.component').then(m => m.StructuresComponent)
      },
      {
        path: 'demandes-agrement',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./demandes-agrement/demandes-agrement.component')
            .then(m => m.DemandesAgrementComponent)
      },
      {
        // A2 (2026-12-26) : les gardes des pharmacies, ce soir et les 7 jours suivants.
        path: 'gardes-pharmacies',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./gardes-pharmacies/gardes-pharmacies.component').then(m => m.GardesPharmaciesComponent)
      },
      {
        path: 'export',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./export/export.component').then(m => m.ExportComponent)
      },
      {
        path: 'demandes-rgpd',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./demandes-rgpd/demandes-rgpd.component').then(m => m.DemandesRgpdComponent)
      },
      {
        path: 'comptes',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./comptes/comptes.component').then(m => m.ComptesComponent)
      },
      // Recruter l'encadrement n'appartient qu'au super administrateur : un
      // administrateur national qui nommerait ses pairs se donnerait des
      // collegues sans que personne l'ait decide.
      {
        path: 'administrateurs',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./administrateurs/administrateurs.component').then(m => m.AdministrateursComponent)
      },
      {
        path: 'livreurs',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./livreurs/livreurs.component').then(m => m.LivreursComponent)
      },
      {
        // Les memes roles que la creation des livreurs : examiner une
        // candidature n'est qu'une autre facon de recruter.
        path: 'candidatures-livreurs',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./candidatures-livreurs/candidatures-livreurs.component')
            .then(m => m.CandidaturesLivreursComponent)
      },
      {
        // L'espace /admin accueille aussi l'admin regional et l'admin de
        // structure ; l'API d'assurance ne repond qu'a l'administration
        // nationale. Cacher l'entree de menu ne suffit pas : l'URL se tape.
        path: 'assurance',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./assurance/assurance.component').then(m => m.AssuranceComponent)
      },
      {
        path: 'journal',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./journal/journal.component').then(m => m.JournalComponent)
      },
      // Les messages du formulaire de contact de la page d'accueil, lus par le
      // super administrateur seul. L'API refuse les autres.
      {
        path: 'messages',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./messages/messages.component').then(m => m.MessagesContactComponent)
      },
      // P9 : l'ecran d'exploitation des envois, au super administrateur seul -
      // comme les parametres ou se regle l'expedition. L'API refuse les autres.
      // Le rapprochement quotidien des paiements (EF-08-08) : au super
      // administrateur, comme les envois. L'API refuse les autres.
      {
        path: 'rapprochement',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./rapprochement/rapprochement.component').then(m => m.RapprochementComponent)
      },
      // R1 / R2 (2026-12-26) : la commission et les releves, super admin seul.
      {
        path: 'argent',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./argent/argent-admin.component').then(m => m.ArgentAdminComponent)
      },
      // Les bilans des structures (2026-12-31) : mois, trimestre, annee.
      {
        path: 'bilans',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./bilans/bilans-admin.component').then(m => m.BilansAdminComponent)
      },
      // Lot T6 : les remboursements des seances en ligne. L'argent est sur le
      // compte Chap Chap Pay de la plateforme : super administrateur seul.
      {
        path: 'remboursements-seance',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./remboursements-seance/remboursements-seance.component').then(m => m.RemboursementsSeanceComponent)
      },
      {
        path: 'envois',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./envois/envois.component').then(m => m.EnvoisComponent)
      },
      // Le catalogue national des medicaments, charge depuis le registre
      // officiel : l'administration nationale et le super admin, comme l'API.
      {
        path: 'catalogue',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./catalogue/catalogue.component').then(m => m.CatalogueNationalComponent)
      },
      // Lot T5 : ce qui se prescrit, ou non, en consultation en ligne. La
      // liste nationale et la case « reglemente » : l'administration
      // nationale et le super admin, comme l'API.
      {
        path: 'prescription-distance',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./prescription-distance/prescription-distance.component').then(m => m.PrescriptionDistanceComponent)
      },
      // Les demandes d'ajout au catalogue venues des pharmacies : le super
      // admin seul decide, comme l'API.
      {
        path: 'demandes-produits',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./demandes-produits/demandes-produits.component').then(m => m.DemandesProduitsAdminComponent)
      },
      // Les demandes de changement de nom des structures (2026-12-31).
      {
        path: 'demandes-nom',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./demandes-nom/demandes-nom.component').then(m => m.DemandesNomAdminComponent)
      },
      // M1 : le referentiel geographique vaut pour toute l'installation ;
      // l'API ne l'ouvre en ecriture qu'a l'administration nationale.
      {
        path: 'geographie',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('./geographie/geographie.component').then(m => m.GeographieComponent)
      },
      {
        path: 'bris-de-glace',
        canActivate: [roleGuard],
        data: { roles: ['ADMIN_STRUCTURE', 'ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'] },
        loadComponent: () =>
          import('../commun/bris-de-glace/bris-de-glace-revue.component').then(m => m.BrisDeGlaceRevueComponent)
      },
      {
        path: 'settings',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./settings/settings.component').then(m => m.SettingsComponent)
      },
      {
        // Les textes des ecrans (2026-12-12) : le super-admin seul.
        path: 'textes-du-site',
        canActivate: [roleGuard],
        data: { roles: ['SUPER_ADMIN'] },
        loadComponent: () =>
          import('./textes-site/textes-site.component').then(m => m.TextesSiteComponent)
      }
    ]
  }
];
