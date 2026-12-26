// features/assureur/assureur.routes.ts
//
// L'espace de la compagnie d'assurance (addendum du 2026-09-28, point 5.2).
import { Routes } from '@angular/router';
import { GROUPES_PARAMETRES, groupesAssureur } from '../../shared/components/parametres-structure/groupes-parametres';

export const ASSUREUR_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../../shared/components/assureur-layout/assureur-layout.component')
        .then(m => m.AssureurLayoutComponent),
    children: [
      { path: '', redirectTo: 'tableau-de-bord', pathMatch: 'full' },
      // Lot A (2026-12-15) : les parametres de la compagnie, ranges en cartes.
      {
        path: 'parametres',
        providers: [{ provide: GROUPES_PARAMETRES, useFactory: groupesAssureur }],
        loadComponent: () =>
          import('../../shared/components/parametres-structure/parametres-structure.component').then(m => m.ParametresStructureComponent)
      },
      {
        path: 'tableau-de-bord',
        loadComponent: () =>
          import('./tableau-de-bord/tableau-de-bord.component')
            .then(m => m.AssureurTableauDeBordComponent)
      },
      {
        path: 'assures',
        loadComponent: () =>
          import('./assures/assures.component').then(m => m.AssureurAssuresComponent)
      },
      {
        path: 'contrats',
        loadComponent: () =>
          import('./contrats/contrats.component').then(m => m.AssureurContratsComponent)
      },
      {
        // 2026-12-26 : les produits exclus ou pris malgre leur categorie.
        path: 'produits',
        loadComponent: () =>
          import('./produits/produits-couverts.component').then(m => m.ProduitsCouvertsComponent)
      },
      {
        path: 'pharmacies',
        loadComponent: () =>
          import('./pharmacies/pharmacies.component').then(m => m.AssureurPharmaciesComponent)
      },
      // La messagerie interne de la structure (2026-12-05).
      {
        path: 'messagerie',
        loadComponent: () => import('../../shared/components/messagerie/messagerie.component').then(m => m.MessagerieComponent),
      },
      // La boite de la structure (messagerie, lot 3) ; le responsable seul (l'API refuse les autres).
      { path: 'boite', loadComponent: () => import('../../shared/components/boite-structure/boite-structure.component').then(m => m.BoiteStructureComponent) },
      {
        // Le profil de la structure (2026-12-05) ; le responsable seul (l'API refuse les autres).
        path: 'profil',
        loadComponent: () =>
          import('../../shared/components/profil-structure/profil-structure.component').then(m => m.ProfilStructureComponent)
      },
      {
        path: 'apparence',
        loadComponent: () =>
          import('../../shared/components/apparence-structure/apparence-structure.component').then(m => m.ApparenceStructureComponent)
      },
      {
        // Lot C des parametres (2026-12-15) : les donnees de la structure en CSV ; le responsable seul.
        path: 'export',
        loadComponent: () =>
          import('../../shared/components/export-structure/export-structure.component').then(m => m.ExportStructureComponent)
      },
      {
        // Lot C des parametres (2026-12-15) : les appareils connectes du personnel ; le responsable seul.
        path: 'appareils',
        loadComponent: () =>
          import('../../shared/components/appareils-personnel/appareils-personnel.component').then(m => m.AppareilsPersonnelComponent)
      },
      {
        // Lot B des parametres (2026-12-15) : ce que la structure recoit par courriel ; le responsable seul.
        path: 'notifications',
        loadComponent: () =>
          import('../../shared/components/notifications-structure/notifications-structure.component').then(m => m.NotificationsStructureComponent)
      }
    ]
  }
];
