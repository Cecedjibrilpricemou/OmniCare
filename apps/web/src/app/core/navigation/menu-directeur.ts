// core/navigation/menu-directeur.ts — le directeur, dans l'espace de son etablissement.
//
// **Pas d'interface a part.** Comme le titulaire d'une officine, qui tient
// son comptoir et gere son officine depuis l'espace pharmacie, le directeur
// d'un hopital, d'un centre ou d'un laboratoire entre dans l'espace de son
// etablissement - celui de son personnel - et y voit en plus les menus de
// gestion : son equipe, ses pharmacies, son argent.
//
// Lot A (2026-12-15) : la barre garde le travail de tous les jours. Ce qui se
// regle une fois (profil, horaires, prix, regles de caisse, services, metiers,
// chambres, dossier...) vit dans « Parametres », un lien en bas du menu :
// voir parametres-structure.ts.
//
//   - un etablissement qui recoit des patients : l'espace de l'accueil, /hopital ;
//   - un laboratoire : l'espace du laboratoire, /laboratoire.
//
// **Tout, sauf le soin** : aucune entree n'ouvre une consultation, une
// prescription ou une valeur d'analyse (l'API les lui refuse).
import type { TypeStructure } from '@baobaoheath/shared-types';

export interface EntreeNav {
  labelKey: string;
  icon: string;
  route: string;
}

export interface RubriqueNav {
  titreKey: string;
  /**
   * Menu depliant (2026-12-05) : une rubrique qui a une icone se deplie sous
   * son titre. Sans icone, ses entrees s'affichent a plat sous le titre (le
   * menu du personnel).
   */
  icon?: string;
  /** Une seule entree, montree comme un lien direct, sans titre (le tableau de bord). */
  direct?: boolean;
  items: EntreeNav[];
}

/** Les structures qui recoivent des patients : elles ont un accueil. */
export const TYPES_AVEC_ACCUEIL: readonly TypeStructure[] = ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'];
/** Les structures qui ont des services (Urgences, Maternite...). */
export const TYPES_AVEC_SERVICES: readonly TypeStructure[] = ['CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE'];
/** Les structures qui realisent des analyses. */
export const TYPES_AVEC_LABORATOIRE: readonly TypeStructure[] = ['CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE', 'LABORATOIRE'];

export type EspaceDirecteur = '/hopital' | '/laboratoire';

/** L'espace ou travaille le directeur : celui de son personnel. */
export function espaceDuDirecteur(type: TypeStructure | null | undefined): EspaceDirecteur {
  return type === 'LABORATOIRE' ? '/laboratoire' : '/hopital';
}

/** La page d'arrivee du directeur : le pilotage de son etablissement. */
export function accueilDuDirecteur(type: TypeStructure | null | undefined): string {
  return `${espaceDuDirecteur(type)}/pilotage`;
}

/**
 * Les rubriques du menu du directeur. `type` vaut `null` tant que la
 * structure n'est pas connue : le menu montre alors l'essentiel, puis se
 * complete.
 *
 * Menu depliant (2026-12-05) : le tableau de bord est un lien direct ; chaque
 * autre rubrique a son icone et se deplie. Une rubrique sans entree pour ce
 * type d'etablissement n'est pas montree. Les Parametres ferment le menu.
 */
export function rubriquesDirecteur(type: TypeStructure | null, hospitaliere: boolean): RubriqueNav[] {
  const R = espaceDuDirecteur(type);
  const accueil = !!type && TYPES_AVEC_ACCUEIL.includes(type);
  const services = !!type && TYPES_AVEC_SERVICES.includes(type);

  // Le pilotage : le tableau de bord, en lien direct.
  const rubriques: RubriqueNav[] = [
    { titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_PILOTAGE', direct: true, items: [
      { labelKey: 'ADMIN_STRUCTURE.NAV_DASHBOARD', icon: 'pi-home', route: `${R}/pilotage` },
    ] },
    // La messagerie interne (2026-12-05) : un lien direct, sous le tableau de bord.
    { titreKey: 'MESSAGERIE.NAV', direct: true, items: [
      { labelKey: 'MESSAGERIE.NAV', icon: 'pi-comments', route: `${R}/messagerie` },
    ] },
    // La boite de la structure (lot 3) : ce que le public lui ecrit, juste apres.
    { titreKey: 'BOITE_STRUCTURE.NAV', direct: true, items: [
      { labelKey: 'BOITE_STRUCTURE.NAV', icon: 'pi-inbox', route: `${R}/boite` },
    ] },
  ];

  // L'argent de l'etablissement : ses comptes (lot 4). Ses prix, ses regles de
  // caisse et ses assureurs sont dans les Parametres (lot A).
  if (accueil) {
    rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_ARGENT', direct: true, items: [
      { labelKey: 'ADMIN_STRUCTURE.NAV_FINANCES', icon: 'pi-chart-line', route: `${R}/finances` },
    ] });
  } else if (type === 'LABORATOIRE') {
    // A1a (2026-12-16) : le laboratoire autonome encaisse ses analyses.
    rubriques.push({ titreKey: 'HOPITAL.NAV_CAISSE', direct: true, items: [
      { labelKey: 'HOPITAL.NAV_CAISSE', icon: 'pi-wallet', route: '/laboratoire/caisse' },
    ] });
  }

  // L'accueil des patients, et leurs identites.
  const accueilItems: EntreeNav[] = [];
  if (accueil) {
    accueilItems.push(
      { labelKey: 'ADMIN_STRUCTURE.NAV_ACCUEIL_ACTIVITE', icon: 'pi-chart-bar', route: '/hopital/tableau-de-bord' },
      { labelKey: 'ADMIN_STRUCTURE.NAV_ADMISSIONS', icon: 'pi-user-plus', route: '/hopital/admission' },
      { labelKey: 'ADMIN_STRUCTURE.NAV_RDV', icon: 'pi-inbox', route: '/hopital/demandes' },
      // Lot T2 : les consultations en ligne, a cote des demandes.
      { labelKey: 'ADMIN_STRUCTURE.NAV_TELECONSULTATIONS', icon: 'pi-video', route: '/hopital/teleconsultations' },
      { labelKey: 'ADMIN_STRUCTURE.NAV_PRESENCES', icon: 'pi-check-square', route: '/hopital/presences' },
      { labelKey: 'ADMIN_STRUCTURE.NAV_EPISODES', icon: 'pi-folder', route: '/hopital/episodes' },
    );
  }
  if (!type || accueil) {
    accueilItems.push({ labelKey: 'ADMIN_STRUCTURE.NAV_IDENTITES', icon: 'pi-id-card', route: '/hopital/identites' });
  }
  rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_ACCUEIL', icon: 'pi-user-plus', items: accueilItems });

  // L'hospitalisation, la ou il y a des services : les lits (lots 6a et 6b).
  if (services) {
    rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_HOSPITALISATION', icon: 'pi-building', items: [
      { labelKey: 'ADMIN_STRUCTURE.NAV_PLAN_LITS', icon: 'pi-table', route: '/hopital/plan-lits' },
      { labelKey: 'ADMIN_STRUCTURE.NAV_HOSPITALISATIONS', icon: 'pi-building', route: '/hopital/hospitalisations' },
    ] });
  }

  if (type && TYPES_AVEC_LABORATOIRE.includes(type)) {
    // Dans un laboratoire, ses ecrans sont ceux de l'espace ; dans un
    // hopital, ils vivent sous /hopital/laboratoire, sans changer d'espace.
    const L = type === 'LABORATOIRE' ? '/laboratoire' : '/hopital/laboratoire';
    rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_LABO', icon: 'pi-filter', items: [
      { labelKey: 'ADMIN_STRUCTURE.NAV_LABO_ACTIVITE', icon: 'pi-chart-line', route: `${L}/tableau-de-bord` },
      { labelKey: 'ADMIN_STRUCTURE.NAV_ANALYSES', icon: 'pi-filter', route: `${L}/demandes` },
    ] });
  }

  // Ses pharmacies et son stock, dans un etablissement hospitalier.
  if (hospitaliere) {
    rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_PHARMACIE', icon: 'pi-box', items: [
      { labelKey: 'ADMIN_STRUCTURE.NAV_PHARMACIES', icon: 'pi-building', route: `${R}/pharmacies` },
      { labelKey: 'ADMIN_STRUCTURE.NAV_STOCK', icon: 'pi-box', route: `${R}/stock` },
    ] });
  } else if (services) {
    // 2026-12-16 : un centre de sante hospitalise, donc donne des medicaments
    // au lit. Il a le stock des soins, en lien direct ; pas de pharmacie.
    rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_STOCK', direct: true, items: [
      { labelKey: 'ADMIN_STRUCTURE.NAV_STOCK', icon: 'pi-box', route: `${R}/stock` },
    ] });
  }

  // Son personnel. Les metiers, les services et la relecture des acces
  // d'urgence sont dans les Parametres (lot A).
  rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_EQUIPE', direct: true, items: [
    { labelKey: 'ADMIN_STRUCTURE.NAV_AGENTS', icon: 'pi-users', route: `${R}/agents` },
  ] });

  // Lot A (2026-12-15) : tous les reglages de l'etablissement, un seul lien.
  rubriques.push({ titreKey: 'PARAMETRES.NAV', direct: true, items: [
    { labelKey: 'PARAMETRES.NAV', icon: 'pi-cog', route: `${R}/parametres` },
  ] });

  return rubriques.filter((r) => r.items.length > 0);
}

/**
 * Une ancienne adresse de l'interface d'administration, traduite dans
 * l'espace de l'etablissement : un favori, un lien recu par courriel ou un
 * onglet rouvert continuent de mener au bon ecran.
 *
 *   /admin-structure, /admin-structure/dashboard  -> {espace}/pilotage
 *   /admin-structure/accueil/x                    -> /hopital/x
 *   /admin-structure/laboratoire/x                -> /laboratoire/x ou /hopital/laboratoire/x
 *   /admin-structure/x                            -> {espace}/x
 */
export function traduireAncienneAdresse(url: string, type: TypeStructure | null | undefined): string {
  const [chemin, ...reste] = url.split(/(?=[?#])/);
  const suite = reste.join('');
  const R = espaceDuDirecteur(type);
  const sous = (chemin ?? '').replace(/^\/admin-structure\/?/, '').replace(/\/$/, '');
  let cible: string;
  if (sous === '' || sous === 'dashboard') cible = `${R}/pilotage`;
  else if (sous === 'accueil' || sous.startsWith('accueil/')) cible = `/hopital/${sous.slice('accueil'.length).replace(/^\//, '') || 'tableau-de-bord'}`;
  else if (sous === 'laboratoire' || sous.startsWith('laboratoire/')) {
    const fin = sous.slice('laboratoire'.length).replace(/^\//, '') || 'tableau-de-bord';
    cible = type === 'LABORATOIRE' ? `/laboratoire/${fin}` : `/hopital/laboratoire/${fin}`;
  } else cible = `${R}/${sous}`;
  return cible + suite;
}
