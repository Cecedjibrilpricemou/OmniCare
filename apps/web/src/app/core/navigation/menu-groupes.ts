// core/navigation/menu-groupes.ts — ranger un menu a plat dans ses rubriques
// depliantes (2026-12-05).
//
// Chaque espace garde sa liste d'entrees et ses filtres (poste, metier,
// permissions) : on la range ensuite selon un plan. Une entree que le plan
// ne cite pas n'est jamais perdue : elle s'ajoute a la fin, en lien direct.
// Une rubrique vide disparait ; une rubrique d'une seule entree s'affiche en
// lien direct (le composant du menu s'en charge).
import type { EntreeNav, RubriqueNav } from './menu-directeur';

export interface PlanRubrique {
  titreKey: string;
  /** Sans icone : un lien direct (sa premiere route). */
  icon?: string;
  routes: string[];
}

export function grouperMenu(items: readonly EntreeNav[], plan: readonly PlanRubrique[]): RubriqueNav[] {
  const parRoute = new Map(items.map((i) => [i.route, i]));
  const placees = new Set<string>();
  const rubriques: RubriqueNav[] = plan.map((p) => {
    const entrees = p.routes.flatMap((r) => {
      const i = parRoute.get(r);
      if (!i || placees.has(r)) return [];
      placees.add(r);
      return [i];
    });
    return p.icon ? { titreKey: p.titreKey, icon: p.icon, items: entrees } : { titreKey: p.titreKey, direct: true, items: entrees };
  });
  for (const i of items) {
    if (!placees.has(i.route)) rubriques.push({ titreKey: i.labelKey, direct: true, items: [i] });
  }
  return rubriques.filter((r) => r.items.length > 0);
}

// ── Les plans valides le 2026-12-05 ─────────────────────────────────────

/** La pharmacie : tableau de bord et caisse en liens directs (l'ecran de tous les jours). */
export const PLAN_PHARMACIE: readonly PlanRubrique[] = [
  { titreKey: 'PHARMACIEN.NAV_TABLEAU_DE_BORD', routes: ['/pharmacien/tableau-de-bord'] },
  { titreKey: 'PHARMACIEN.NAV_CAISSE', routes: ['/pharmacien/caisse'] },
  { titreKey: 'PHARMACIEN.NAV_RUBRIQUE_VENTES', icon: 'pi-shopping-cart', routes: ['/pharmacien/commandes', '/pharmacien/ordonnances', '/pharmacien/palmares', '/pharmacien/controle-caisse', '/pharmacien/comptes'] },
  { titreKey: 'PHARMACIEN.NAV_RUBRIQUE_STOCK', icon: 'pi-box', routes: ['/pharmacien/stocks', '/pharmacien/achats', '/pharmacien/approvisionnements', '/pharmacien/peremptions', '/pharmacien/inventaire', '/pharmacien/demandes-produits'] },
  { titreKey: 'PHARMACIEN.NAV_RUBRIQUE_EQUIPE', icon: 'pi-users', routes: ['/pharmacien/agents'] },
  // A2 (2026-12-26) : les gardes de l'officine, en lien direct.
  { titreKey: 'PHARMACIEN.NAV_GARDES', routes: ['/pharmacien/gardes'] },
  { titreKey: 'MESSAGERIE.NAV', routes: ['/pharmacien/messagerie'] },
  { titreKey: 'BOITE_STRUCTURE.NAV', routes: ['/pharmacien/boite'] },
  // Lot A (2026-12-15) : les reglages de l'officine, une seule page, en bas du menu.
  { titreKey: 'PARAMETRES.NAV', routes: ['/pharmacien/parametres'] },
];

/** Le medecin (et la sage-femme, meme espace). */
export const PLAN_MEDECIN: readonly PlanRubrique[] = [
  { titreKey: 'MEDECIN.NAV_DASHBOARD', routes: ['/medecin/dashboard'] },
  { titreKey: 'MEDECIN.NAV_RUBRIQUE_CONSULTATIONS', icon: 'pi-check-circle', routes: ['/medecin/consultations', '/medecin/demandes', '/medecin/agenda'] },
  { titreKey: 'MEDECIN.NAV_RUBRIQUE_HOSPITALISATION', icon: 'pi-building', routes: ['/medecin/lits', '/medecin/hospitalisations', '/medecin/maternite'] },
  { titreKey: 'MEDECIN.NAV_RUBRIQUE_SUIVI', icon: 'pi-send', routes: ['/medecin/resultats', '/medecin/orientations', '/medecin/referencements', '/medecin/bris-de-glace'] },
  { titreKey: 'MEDECIN.NAV_MESSAGERIE', routes: ['/medecin/messagerie'] },
];

/** Le patient. */
export const PLAN_PATIENT: readonly PlanRubrique[] = [
  { titreKey: 'PATIENT.NAV_DASHBOARD', routes: ['/patient/dashboard'] },
  { titreKey: 'PATIENT.NAV_PARCOURS', routes: ['/patient/parcours'] },
  { titreKey: 'PATIENT.NAV_RUBRIQUE_SOINS', icon: 'pi-heart', routes: ['/patient/rendez-vous', '/patient/ordonnances', '/patient/resultats', '/patient/documents', '/patient/grossesse', '/patient/carnet-vaccinal'] },
  { titreKey: 'PATIENT.NAV_RUBRIQUE_PHARMACIE', icon: 'pi-shopping-bag', routes: ['/patient/commandes', '/patient/paiements', '/patient/cartes-assurance'] },
  { titreKey: 'PATIENT.NAV_RUBRIQUE_COMPTE', icon: 'pi-user', routes: ['/patient/profil', '/patient/qr-code', '/patient/acces-dossier', '/patient/consentements'] },
];

/** L'administration de la plateforme. */
export const PLAN_ADMIN: readonly PlanRubrique[] = [
  { titreKey: 'ADMIN.NAV_ANALYTICS', routes: ['/admin/analytics'] },
  { titreKey: 'ADMIN.NAV_RUBRIQUE_STRUCTURES', icon: 'pi-building', routes: ['/admin/structures', '/admin/demandes-nom', '/admin/demandes-agrement', '/admin/assurance', '/admin/gardes-pharmacies'] },
  { titreKey: 'ADMIN.NAV_RUBRIQUE_COMPTES', icon: 'pi-users', routes: ['/admin/comptes', '/admin/administrateurs', '/admin/livreurs', '/admin/candidatures-livreurs'] },
  { titreKey: 'ADMIN.NAV_RUBRIQUE_CATALOGUE', icon: 'pi-book', routes: ['/admin/catalogue', '/admin/demandes-produits', '/admin/prescription-distance'] },
  { titreKey: 'ADMIN.NAV_RUBRIQUE_ECHANGES', icon: 'pi-envelope', routes: ['/admin/messages', '/admin/envois'] },
  { titreKey: 'ADMIN.NAV_RUBRIQUE_CONTROLE', icon: 'pi-shield', routes: ['/admin/journal', '/admin/bris-de-glace', '/admin/demandes-rgpd', '/admin/rapprochement', '/admin/remboursements-seance', '/admin/argent', '/admin/bilans'] },
  { titreKey: 'ADMIN.NAV_RUBRIQUE_PLATEFORME', icon: 'pi-cog', routes: ['/admin/settings', '/admin/textes-du-site', '/admin/geographie', '/admin/export'] },
];
