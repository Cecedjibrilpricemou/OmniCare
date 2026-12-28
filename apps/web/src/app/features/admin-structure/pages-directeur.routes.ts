// features/admin-structure/pages-directeur.routes.ts — les menus de gestion.
//
// Les pages que le directeur voit en plus, dans l'espace de son
// etablissement : son pilotage, son equipe, son dossier, son apparence. Le
// personnel de l'espace n'y entre pas - la garde le renvoie a son accueil,
// comme la pharmacie cache au caissier les menus du titulaire.
import type { CodePermission } from '@baobaoheath/shared-types';
import { delegationGuard } from '../../core/guards/delegation.guard';
import { Routes } from '@angular/router';
import { roleGuard } from '../../core/guards/role.guard';
import { SOURCE_POSITION } from '../pharmacien/position/position.component';
import { sourcePositionStructure } from './position/source-position-structure';
import { SOURCE_HORAIRES } from '../pharmacien/horaires/horaires.component';
import { sourceHorairesStructure } from './horaires/source-horaires-structure';
import { GROUPES_PARAMETRES, groupesDirecteur } from '../../shared/components/parametres-structure/groupes-parametres';
import { SOURCE_CONNEXIONS } from '../pharmacien/connexions/connexions.component';

const DIRECTEUR = { canActivate: [roleGuard], data: { roles: ['ADMIN_STRUCTURE'] } };
/**
 * Lot M-b (2026-12-05) : une page de gestion que l'administrateur peut deleguer
 * a un metier de l'accueil ou de la caisse. La garde verifie la delegation.
 */
const DELEGUE = (delegation: CodePermission) => ({
  canActivate: [roleGuard, delegationGuard],
  data: { roles: ['ADMIN_STRUCTURE', 'AGENT_ACCUEIL', 'CAISSIER'], delegation },
});

/** Les pages communes a tous les etablissements. */
export const PAGES_DIRECTEUR: Routes = [
  // Lot A (2026-12-15) : les parametres de l'etablissement, ranges en cartes.
  {
    path: 'parametres', ...DIRECTEUR,
    providers: [{ provide: GROUPES_PARAMETRES, useFactory: groupesDirecteur }],
    loadComponent: () => import('../../shared/components/parametres-structure/parametres-structure.component').then(m => m.ParametresStructureComponent),
  },
  { path: 'pilotage', ...DIRECTEUR, loadComponent: () => import('./dashboard/dashboard.component').then(m => m.AdminStructureDashboardComponent) },
  // Les metiers de l'etablissement (2026-12-04).
  { path: 'metiers', ...DIRECTEUR, loadComponent: () => import('./metiers/metiers.component').then(m => m.MetiersComponent) },
  { path: 'agents', ...DIRECTEUR, loadComponent: () => import('./agents/agents.component').then(m => m.AgentsComponent) },
  // Le dossier reglementaire de son etablissement : completer un dossier
  // ancien, et remplacer un agrement renouvele.
  { path: 'dossier', ...DIRECTEUR, loadComponent: () => import('./dossier/dossier.component').then(m => m.AdminStructureDossierComponent) },
  // EF-11-01 : la structure se pose elle-meme sur la carte publique. La page
  // est celle des pharmacies, avec la source de la structure.
  {
    path: 'position', ...DIRECTEUR,
    providers: [{ provide: SOURCE_POSITION, useFactory: sourcePositionStructure }],
    loadComponent: () => import('../pharmacien/position/position.component').then(m => m.PositionComponent),
  },
  // Ses horaires d'ouverture, montres sur la carte publique (2026-12-02).
  {
    path: 'horaires', ...DIRECTEUR,
    providers: [{ provide: SOURCE_HORAIRES, useFactory: sourceHorairesStructure }],
    loadComponent: () => import('../pharmacien/horaires/horaires.component').then(m => m.HorairesComponent),
  },
  // Le profil de la structure (2026-12-05) : nom, logo, coordonnees, mot de passe.
  // La boite de la structure (messagerie, lot 3) : deleguee a l'accueil ou a la caisse s'il le veut.
  { path: 'boite', ...DELEGUE('BOITE_STRUCTURE'), loadComponent: () => import('../../shared/components/boite-structure/boite-structure.component').then(m => m.BoiteStructureComponent) },
  { path: 'profil', ...DIRECTEUR, loadComponent: () => import('../../shared/components/profil-structure/profil-structure.component').then(m => m.ProfilStructureComponent) },
  { path: 'apparence', ...DIRECTEUR, loadComponent: () => import('../../shared/components/apparence-structure/apparence-structure.component').then(m => m.ApparenceStructureComponent) },
  // Lot B des parametres (2026-12-15) : ce que l'etablissement recoit par courriel.
  { path: 'notifications', ...DIRECTEUR, loadComponent: () => import('../../shared/components/notifications-structure/notifications-structure.component').then(m => m.NotificationsStructureComponent) },
  // La relecture des acces d'urgence pris dans son etablissement, et eux
  // seuls : l'API limite au sien ce qu'elle lui montre.
  // Lot B des parametres (2026-12-15) : les connexions du personnel ; la page est celle de l'officine.
  {
    path: 'connexions', ...DIRECTEUR,
    providers: [{ provide: SOURCE_CONNEXIONS, useValue: { url: '/admin-structure/connexions', sousTitreKey: 'PARAMETRES.CONNEXIONS_SOUS_TITRE' } }],
    loadComponent: () => import('../pharmacien/connexions/connexions.component').then(m => m.ConnexionsComponent),
  },
  // Lot C des parametres (2026-12-15) : les appareils connectes du personnel.
  // Lot C des parametres (2026-12-15) : l'en-tete des documents imprimes.
  { path: 'entete', ...DIRECTEUR, loadComponent: () => import('../../shared/components/entete-documents/entete-documents.component').then(m => m.EnteteDocumentsComponent) },
  { path: 'export', ...DIRECTEUR, loadComponent: () => import('../../shared/components/export-structure/export-structure.component').then(m => m.ExportStructureComponent) },
  { path: 'appareils', ...DIRECTEUR, loadComponent: () => import('../../shared/components/appareils-personnel/appareils-personnel.component').then(m => m.AppareilsPersonnelComponent) },
  // 2026-12-28 : l'application d'authentification du personnel.
  { path: 'securite-connexion', ...DIRECTEUR, loadComponent: () => import('../../shared/components/securite-connexion-structure/securite-connexion-structure.component').then(m => m.SecuriteConnexionStructureComponent) },
  { path: 'acces-urgence', ...DIRECTEUR, loadComponent: () => import('../commun/bris-de-glace/bris-de-glace-revue.component').then(m => m.BrisDeGlaceRevueComponent) },
];

/** Les pages d'un etablissement qui recoit des patients. */
export const PAGES_DIRECTEUR_ETABLISSEMENT: Routes = [
  ...PAGES_DIRECTEUR,
  // L'argent de l'etablissement, lot 1 (2026-12-02) : ses prix et ses regles de caisse.
  { path: 'tarifs', ...DELEGUE('GESTION_TARIFS'), loadComponent: () => import('./tarifs/tarifs.component').then(m => m.TarifsComponent) },
  // Lot A (2026-12-15) : les regles de caisse, leur page ; meme delegation que les tarifs.
  { path: 'regles-caisse', ...DELEGUE('GESTION_TARIFS'), loadComponent: () => import('./regles-caisse/regles-caisse.component').then(m => m.ReglesCaisseComponent) },
  // Lot A : les heures des equipes de jour et de nuit, leur page. Le responsable seul, comme l'API.
  { path: 'equipes', ...DIRECTEUR, loadComponent: () => import('./equipes/heures-equipes-structure.component').then(m => m.HeuresEquipesStructureComponent) },
  // Lot T7 (2026-12-14) : la consultation en ligne, sa page. Le responsable seul.
  { path: 'teleconsultation', ...DIRECTEUR, loadComponent: () => import('./teleconsultation/reglages-teleconsultation.component').then(m => m.ReglagesTeleconsultationComponent) },
  // Lot 4 (2026-12-04) : l'argent de l'etablissement, jour, semaine, mois, semestre, annee.
  // Lot 6a (2026-12-04) : ses categories de chambre, ses chambres et leurs lits.
  { path: 'chambres', ...DELEGUE('GESTION_CHAMBRES'), loadComponent: () => import('./chambres/chambres.component').then(m => m.ChambresComponent) },
  // Lot 9a (2026-12-04) : le stock de la clinique.
  { path: 'stock', ...DELEGUE('GESTION_STOCK'), loadComponent: () => import('./stock/stock.component').then(m => m.StockCliniqueComponent) },
  { path: 'finances', ...DELEGUE('GESTION_FINANCES'), loadComponent: () => import('./finances/finances.component').then(m => m.FinancesComponent) },
  { path: 'services', ...DIRECTEUR, loadComponent: () => import('./services/services.component').then(m => m.ServicesComponent) },
  { path: 'pharmacies', ...DIRECTEUR, loadComponent: () => import('./pharmacies/pharmacies.component').then(m => m.PharmaciesComponent) },
  // R1 / R2 (2026-12-26) : le numero de reversement et les releves.
  { path: 'argent', ...DIRECTEUR, loadComponent: () => import('../../shared/components/argent-structure/argent-structure.component').then(m => m.ArgentStructureComponent) },
  { path: 'assurances', ...DIRECTEUR, loadComponent: () => import('./assurances/assurances.component').then(m => m.AssurancesComponent) },
  // Le carnet d'adresses : les laboratoires conseilles aux medecins de
  // l'etablissement. Ce n'est pas un contrat, seulement un ordre de liste.
  { path: 'conseillees', ...DIRECTEUR, loadComponent: () => import('./conseillees/conseillees.component').then(m => m.ConseilleesComponent) },
];
