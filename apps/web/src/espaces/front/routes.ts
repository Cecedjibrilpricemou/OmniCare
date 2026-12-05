// espaces/front/routes.ts — le front-office (omnicare.pariso.tech).
//
// Le public et les patients : les pages publiques, l'inscription, l'espace
// patient. Aucun ecran de professionnel ni d'administration n'y est compile
// (docs/V2-TROIS-ESPACES.md, sections 3 et 4).
//
// Les anciennes adresses des professionnels renvoient vers la meme page de
// l'espace professionnel ; celles de l'administration tombent sur la page
// introuvable, sans indiquer ou est le back-office.
import type { Routes } from '@angular/router';
import { authGuard } from '../../app/core/guards/auth.guard';
import { espaceGuard } from '../../app/core/guards/espace.guard';
import { roleGuard } from '../../app/core/guards/role.guard';
import { versEspaceProGuard } from '../../app/core/guards/vers-espace-pro.guard';

/** Les debuts d'adresse des espaces de metier, passes a l'espace professionnel. */
export const ANCIENNES_ADRESSES_PRO = [
  'medecin', 'pharmacien', 'hopital', 'laboratoire', 'infirmier', 'asc', 'assureur', 'livreur', 'admin-structure',
] as const;

export const ROUTES_FRONT_OFFICE: Routes = [
  { path: '', loadComponent: () => import('../../app/features/landing/landing.component').then((m) => m.LandingComponent) },
  // La page ouverte par un QR code, pour n'importe quel telephone (2026-12-04).
  { path: 'q/:type/:code', loadComponent: () => import('../../app/features/public/verif-qr/verif-qr.component').then((m) => m.VerifQrComponent) },
  // « Ecrire a la structure » (messagerie, lot 3) : depuis la carte ou le QR de la structure.
  { path: 'structures/:id/ecrire', loadComponent: () => import('../../app/features/public/ecrire-structure/ecrire-structure.component').then((m) => m.EcrireStructureComponent) },
  { path: 'recherche', loadComponent: () => import('../../app/features/public/recherche/recherche.component').then((m) => m.RechercheComponent) },
  {
    path: 'demande-agrement',
    loadComponent: () => import('../../app/features/public/demande-agrement/demande-agrement.component').then((m) => m.DemandeAgrementComponent),
  },
  {
    path: 'devenir-livreur',
    loadComponent: () => import('../../app/features/public/candidature-livreur/candidature-livreur.component').then((m) => m.CandidatureLivreurComponent),
  },
  { path: 'pharmacie/:id', loadComponent: () => import('../../app/features/public/pharmacie/pharmacie.component').then((m) => m.PharmacieComponent) },
  // La connexion et l'inscription des patients.
  { path: 'auth', loadChildren: () => import('../../app/features/auth/auth.routes').then((m) => m.AUTH_ROUTES) },
  {
    path: 'patient',
    canActivate: [authGuard, espaceGuard, roleGuard],
    data: { roles: ['PATIENT'] },
    loadChildren: () => import('../../app/features/patient/patient.routes').then((m) => m.PATIENT_ROUTES),
  },
  { path: 'confidentialite', data: { doc: 'PRIVACY' }, loadComponent: () => import('../../app/features/public/legal/legal.component').then((m) => m.LegalComponent) },
  { path: 'conditions-utilisation', data: { doc: 'TERMS' }, loadComponent: () => import('../../app/features/public/legal/legal.component').then((m) => m.LegalComponent) },
  { path: 'securite', loadComponent: () => import('../../app/features/public/securite/securite.component').then((m) => m.SecuriteComponent) },
  { path: 'professionnels', loadComponent: () => import('../../app/features/public/professionnels/professionnels.component').then((m) => m.ProfessionnelsComponent) },
  { path: 'a-propos', loadComponent: () => import('../../app/features/public/a-propos/a-propos.component').then((m) => m.AProposComponent) },
  // EF-11-01 : la carte des cliniques et des laboratoires, publique.
  { path: 'cliniques-laboratoires', loadComponent: () => import('../../app/features/public/carte-soins/carte-soins.component').then((m) => m.CarteSoinsComponent) },
  { path: 'partenaires', loadComponent: () => import('../../app/features/public/partenaires/partenaires.component').then((m) => m.PartenairesComponent) },
  { path: 'faq', loadComponent: () => import('../../app/features/public/faq/faq.component').then((m) => m.FaqComponent) },
  {
    path: 'unauthorized',
    loadComponent: () => import('../../app/shared/components/unauthorized/unauthorized.component').then((m) => m.UnauthorizedComponent),
  },
  // Les anciennes adresses des professionnels : la meme page, dans leur espace.
  ...ANCIENNES_ADRESSES_PRO.map((chemin) => ({
    path: chemin,
    canActivate: [versEspaceProGuard],
    children: [{ path: '**', children: [] }],
  })),
  // Tout le reste, anciennes adresses de l'administration comprises.
  { path: '**', loadComponent: () => import('../../app/features/public/not-found/not-found.component').then((m) => m.NotFoundComponent) },
];
