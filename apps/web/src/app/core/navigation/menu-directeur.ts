// core/navigation/menu-directeur.ts — le directeur, dans l'espace de son etablissement.
//
// **Pas d'interface a part.** Comme le titulaire d'une officine, qui tient
// son comptoir et gere son officine depuis l'espace pharmacie, le directeur
// d'un hopital, d'un centre ou d'un laboratoire entre dans l'espace de son
// etablissement - celui de son personnel - et y voit en plus les menus de
// gestion : son equipe, ses services, ses pharmacies, son dossier.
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
 * type d'etablissement n'est pas montree.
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

  // L'argent de l'etablissement : ses comptes (lot 4), ses prix, ses assureurs.
  const argent: EntreeNav[] = [];
  if (accueil) {
    argent.push({ labelKey: 'ADMIN_STRUCTURE.NAV_FINANCES', icon: 'pi-chart-line', route: `${R}/finances` });
    argent.push({ labelKey: 'ADMIN_STRUCTURE.NAV_TARIFS', icon: 'pi-wallet', route: `${R}/tarifs` });
  }
  if (hospitaliere) argent.push({ labelKey: 'ADMIN_STRUCTURE.NAV_ASSURANCES', icon: 'pi-shield', route: `${R}/assurances` });
  rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_ARGENT', icon: 'pi-wallet', items: argent });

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
      { labelKey: 'ADMIN_STRUCTURE.NAV_CHAMBRES', icon: 'pi-th-large', route: `${R}/chambres` },
    ] });
  }

  if (type && TYPES_AVEC_LABORATOIRE.includes(type)) {
    // Dans un laboratoire, ses ecrans sont ceux de l'espace ; dans un
    // hopital, ils vivent sous /hopital/laboratoire, sans changer d'espace.
    const L = type === 'LABORATOIRE' ? '/laboratoire' : '/hopital/laboratoire';
    rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_LABO', icon: 'pi-filter', items: [
      { labelKey: 'ADMIN_STRUCTURE.NAV_LABO_ACTIVITE', icon: 'pi-chart-line', route: `${L}/tableau-de-bord` },
      { labelKey: 'ADMIN_STRUCTURE.NAV_PLATEAU', icon: 'pi-th-large', route: `${L}/plateau-technique` },
      { labelKey: 'ADMIN_STRUCTURE.NAV_ANALYSES', icon: 'pi-filter', route: `${L}/demandes` },
    ] });
  }

  // Ses pharmacies et son stock, dans un etablissement hospitalier.
  if (hospitaliere) {
    rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_PHARMACIE', icon: 'pi-box', items: [
      { labelKey: 'ADMIN_STRUCTURE.NAV_PHARMACIES', icon: 'pi-building', route: `${R}/pharmacies` },
      { labelKey: 'ADMIN_STRUCTURE.NAV_STOCK', icon: 'pi-box', route: `${R}/stock` },
    ] });
  }

  const equipe: EntreeNav[] = [{ labelKey: 'ADMIN_STRUCTURE.NAV_AGENTS', icon: 'pi-users', route: `${R}/agents` }];
  // Ses propres metiers (2026-12-04), la ou l'on accueille des patients.
  if (accueil) equipe.push({ labelKey: 'ADMIN_STRUCTURE.NAV_METIERS', icon: 'pi-briefcase', route: `${R}/metiers` });
  if (services) equipe.push({ labelKey: 'ADMIN_STRUCTURE.NAV_SERVICES', icon: 'pi-sitemap', route: `${R}/services` });
  // Relire les acces d'urgence pris par son personnel, dans son etablissement.
  equipe.push({ labelKey: 'ADMIN_STRUCTURE.NAV_ACCES_URGENCE', icon: 'pi-unlock', route: `${R}/acces-urgence` });
  rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_EQUIPE', icon: 'pi-users', items: equipe });

  // Le profil de l'etablissement.
  const etablissement: EntreeNav[] = [
    // Nom, logo, coordonnees et mot de passe (2026-12-05).
    { labelKey: 'PROFIL_STRUCTURE.NAV', icon: 'pi-id-card', route: `${R}/profil` },
  ];
  // Lot T7 (2026-12-14) : la consultation en ligne a sa page, facile a
  // retrouver, plutot qu'un bloc en bas des tarifs.
  if (accueil) {
    etablissement.push({ labelKey: 'ADMIN_STRUCTURE.NAV_REGLAGES_TELE', icon: 'pi-video', route: `${R}/teleconsultation` });
  }
  // EF-11-01 : les structures de la carte publique s'y posent elles-memes ;
  // toutes depuis le 2026-12-02 (hopitaux et centres compris).
  if (accueil || type === 'LABORATOIRE') {
    etablissement.push({ labelKey: 'ADMIN_STRUCTURE.NAV_HORAIRES', icon: 'pi-clock', route: `${R}/horaires` });
    etablissement.push({ labelKey: 'ADMIN_STRUCTURE.NAV_POSITION', icon: 'pi-map-marker', route: `${R}/position` });
  }
  // Un laboratoire ne conseille pas d'autres laboratoires a ses medecins.
  if (type !== 'LABORATOIRE') {
    etablissement.push({ labelKey: 'ADMIN_STRUCTURE.NAV_CONSEILLEES', icon: 'pi-sitemap', route: `${R}/conseillees` });
  }
  etablissement.push({ labelKey: 'ADMIN_STRUCTURE.NAV_DOSSIER', icon: 'pi-folder-open', route: `${R}/dossier` });
  etablissement.push({ labelKey: 'APPARENCE.NAV', icon: 'pi-palette', route: `${R}/apparence` });
  rubriques.push({ titreKey: 'ADMIN_STRUCTURE.NAV_RUBRIQUE_ETABLISSEMENT', icon: 'pi-cog', items: etablissement });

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
