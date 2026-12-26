// features/pharmacien/pharmacien.routes.ts
import { Routes } from '@angular/router';
import { GROUPES_PARAMETRES, groupesPharmacie } from '../../shared/components/parametres-structure/groupes-parametres';

export const PHARMACIEN_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../../shared/components/pharmacien-layout/pharmacien-layout.component')
        .then(m => m.PharmacienLayoutComponent),
    children: [
      { path: '', redirectTo: 'tableau-de-bord', pathMatch: 'full' },
      // Lot A (2026-12-15) : les parametres de l'officine, ranges en cartes ; le titulaire.
      {
        path: 'parametres',
        providers: [{ provide: GROUPES_PARAMETRES, useFactory: groupesPharmacie }],
        loadComponent: () =>
          import('../../shared/components/parametres-structure/parametres-structure.component').then(m => m.ParametresStructureComponent)
      },
      {
        // Lot B des parametres (2026-12-15) : les seuils du stock ; l'equipe les lit, le titulaire les fixe.
        path: 'seuils',
        loadComponent: () =>
          import('./seuils/seuils-stock.component').then(m => m.SeuilsStockComponent)
      },
      {
        // Lot A : les heures des equipes de jour et de nuit, leur page (l'API refuse les autres que le titulaire).
        path: 'equipes',
        loadComponent: () =>
          import('./equipes/heures-equipes-officine.component').then(m => m.HeuresEquipesOfficineComponent)
      },
      {
        path: 'commandes',
        loadComponent: () =>
          import('./commandes/commandes.component').then(m => m.PharmacienCommandesComponent)
      },
      {
        path: 'ordonnances',
        loadComponent: () =>
          import('./ordonnances/ordonnances.component').then(m => m.OrdonnancesComponent)
      },
      {
        path: 'approvisionnements',
        loadComponent: () =>
          import('./approvisionnements/approvisionnements.component').then(m => m.ApprovisionnementsComponent)
      },
      {
        path: 'peremptions',
        loadComponent: () =>
          import('./peremptions/peremptions.component').then(m => m.PeremptionsComponent)
      },
      {
        path: 'horaires',
        loadComponent: () =>
          import('./horaires/horaires.component').then(m => m.HorairesComponent)
      },
      {
        // R5 (2026-12-26) : dettes fournisseurs, depenses, resultat du mois.
        path: 'comptes',
        loadComponent: () =>
          import('./comptes/comptes.component').then(m => m.ComptesComponent)
      },
      {
        // PH4 (2026-12-26) : les achats, et leurs bons a imprimer.
        path: 'achats',
        loadComponent: () =>
          import('./achats/achats.component').then(m => m.AchatsComponent)
      },
      {
        path: 'achats/bon/:type/:id',
        loadComponent: () =>
          import('./achats/bon-achat.component').then(m => m.BonAchatComponent)
      },
      {
        // PH3 (2026-12-26) : le rapport Z d'une caisse cloturee.
        path: 'caisse/z/:id',
        loadComponent: () =>
          import('./rapport-z/rapport-z.component').then(m => m.RapportZComponent)
      },
      {
        // PH3 (2026-12-26) : le controle du soir, au titulaire.
        path: 'controle-caisse',
        loadComponent: () =>
          import('./controle-caisse/controle-caisse.component').then(m => m.ControleCaisseComponent)
      },
      {
        // PH2 (2026-12-26) : l'inventaire, complet ou partiel.
        path: 'inventaire',
        loadComponent: () =>
          import('./inventaire/inventaire.component').then(m => m.InventaireComponent)
      },
      {
        // A2 (2026-12-26) : les gardes de l'officine.
        path: 'gardes',
        loadComponent: () =>
          import('./gardes/gardes.component').then(m => m.GardesComponent)
      },
      {
        path: 'position',
        loadComponent: () =>
          import('./position/position.component').then(m => m.PositionComponent)
      },
      {
        path: 'caisse',
        loadComponent: () =>
          import('./caisse/caisse.component').then(m => m.CaisseComponent)
      },
      {
        path: 'tableau-de-bord',
        loadComponent: () =>
          import('./tableau-de-bord/tableau-de-bord.component').then(m => m.TableauDeBordComponent)
      },
      {
        path: 'stocks',
        loadComponent: () =>
          import('./stocks/stocks.component').then(m => m.PharmacienStocksComponent)
      },
      {
        // Le palmares des ventes (2026-11-28) : titulaire et adjoint.
        path: 'palmares',
        loadComponent: () =>
          import('./palmares/palmares.component').then(m => m.PalmaresComponent)
      },
      {
        path: 'demandes-produits',
        loadComponent: () =>
          import('./demandes-produits/demandes-produits.component').then(m => m.DemandesProduitsComponent)
      },
      {
        path: 'connexions',
        loadComponent: () =>
          import('./connexions/connexions.component').then(m => m.ConnexionsComponent)
      },
      {
        path: 'agents',
        loadComponent: () =>
          import('./agents/agents.component').then(m => m.AgentsComponent)
      },
      {
        // R1 / R2 (2026-12-26) : le numero de reversement et les releves.
        path: 'argent',
        loadComponent: () =>
          import('../../shared/components/argent-structure/argent-structure.component').then(m => m.ArgentStructureComponent)
      },
      {
        path: 'assurances',
        loadComponent: () =>
          import('../admin-structure/assurances/assurances.component').then(m => m.AssurancesComponent)
      },
      {
        path: 'dossier',
        loadComponent: () =>
          import('./dossier/dossier.component').then(m => m.PharmacienDossierComponent)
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
        // Lot C des parametres (2026-12-15) : l'en-tete des recus de l'officine ; le titulaire seul.
        path: 'entete',
        loadComponent: () =>
          import('../../shared/components/entete-documents/entete-documents.component').then(m => m.EnteteDocumentsComponent)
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
