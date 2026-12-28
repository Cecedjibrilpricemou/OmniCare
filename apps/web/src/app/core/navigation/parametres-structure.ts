// core/navigation/parametres-structure.ts — les parametres d'une structure
// (lot A, 2026-12-15).
//
// La barre de gauche garde le travail de tous les jours. Ce qui se regle une
// fois puis se retouche rarement (le profil, les horaires, les prix, les
// regles de caisse, les heures des equipes...) vit dans une seule page,
// « Parametres », rangee en cartes par theme.
//
// Le compte personnel (mot de passe, telephone, appareils) n'est pas ici :
// il reste dans « Mon compte », en bas du menu, pour tout le monde.
import type { TypeStructure } from '@baobaoheath/shared-types';
import {
  TYPES_AVEC_ACCUEIL,
  TYPES_AVEC_LABORATOIRE,
  TYPES_AVEC_SERVICES,
  espaceDuDirecteur,
  type EntreeNav,
} from './menu-directeur';

export interface CarteParametre extends EntreeNav {
  /** Une phrase qui dit ce que l'on regle sur la page. */
  descKey: string;
}

export interface GroupeParametres {
  /** Le theme : IDENTITE, PUBLIC, ORGANISATION... */
  id: string;
  titreKey: string;
  icon: string;
  cartes: CarteParametre[];
}

const groupe = (id: string, icon: string, cartes: CarteParametre[]): GroupeParametres =>
  ({ id, titreKey: `PARAMETRES.GROUPE_${id}`, icon, cartes });

/**
 * Lot B (2026-12-15) : ce que la structure recoit par courriel. Toutes en ont
 * une ; la page ne propose que ce qui concerne son type.
 */
/** Lot C (2026-12-15) : les deux mentions de l'en-tete des documents imprimes. */
const ENTETE = (base: string): CarteParametre =>
  ({ labelKey: 'PARAMETRES.CARTE_ENTETE', icon: 'pi-file', route: `${base}/entete`, descKey: 'PARAMETRES.DESC_ENTETE' });

/** Lot C (2026-12-15) : les donnees de la structure en CSV, sans contenu medical. */
const donnees = (base: string): GroupeParametres =>
  groupe('DONNEES', 'pi-download', [
    { labelKey: 'PARAMETRES.CARTE_EXPORT', icon: 'pi-download', route: `${base}/export`, descKey: 'PARAMETRES.DESC_EXPORT' },
  ]);

const notifications = (base: string): GroupeParametres =>
  groupe('NOTIFICATIONS', 'pi-envelope', [
    { labelKey: 'PARAMETRES.CARTE_NOTIFICATIONS', icon: 'pi-envelope', route: `${base}/notifications`, descKey: 'PARAMETRES.DESC_NOTIFICATIONS' },
  ]);

/**
 * Les parametres du directeur d'un etablissement, selon son type. `type` vaut
 * `null` tant que la structure n'est pas connue : l'essentiel, puis le reste.
 */
export function parametresDirecteur(type: TypeStructure | null, hospitaliere: boolean, securitePersonnel = false): GroupeParametres[] {
  const R = espaceDuDirecteur(type);
  const accueil = !!type && TYPES_AVEC_ACCUEIL.includes(type);
  const services = !!type && TYPES_AVEC_SERVICES.includes(type);

  const publique: CarteParametre[] = [];
  // EF-11-01 : les structures de la carte publique s'y posent elles-memes.
  if (accueil || type === 'LABORATOIRE') {
    publique.push(
      { labelKey: 'ADMIN_STRUCTURE.NAV_HORAIRES', icon: 'pi-clock', route: `${R}/horaires`, descKey: 'PARAMETRES.DESC_HORAIRES' },
      { labelKey: 'ADMIN_STRUCTURE.NAV_POSITION', icon: 'pi-map-marker', route: `${R}/position`, descKey: 'PARAMETRES.DESC_POSITION' },
    );
  }
  // Un laboratoire ne conseille pas d'autres laboratoires a ses medecins.
  if (type !== 'LABORATOIRE') {
    publique.push({ labelKey: 'ADMIN_STRUCTURE.NAV_CONSEILLEES', icon: 'pi-sitemap', route: `${R}/conseillees`, descKey: 'PARAMETRES.DESC_CONSEILLEES' });
  }

  const organisation: CarteParametre[] = [];
  if (accueil) organisation.push({ labelKey: 'PARAMETRES.CARTE_EQUIPES', icon: 'pi-moon', route: `${R}/equipes`, descKey: 'PARAMETRES.DESC_EQUIPES' });
  if (services) organisation.push({ labelKey: 'ADMIN_STRUCTURE.NAV_SERVICES', icon: 'pi-sitemap', route: `${R}/services`, descKey: 'PARAMETRES.DESC_SERVICES' });
  if (accueil) organisation.push({ labelKey: 'ADMIN_STRUCTURE.NAV_METIERS', icon: 'pi-briefcase', route: `${R}/metiers`, descKey: 'PARAMETRES.DESC_METIERS' });
  if (services) organisation.push({ labelKey: 'ADMIN_STRUCTURE.NAV_CHAMBRES', icon: 'pi-th-large', route: `${R}/chambres`, descKey: 'PARAMETRES.DESC_CHAMBRES' });

  const argent: CarteParametre[] = [];
  if (accueil) {
    argent.push(
      { labelKey: 'ADMIN_STRUCTURE.NAV_TARIFS', icon: 'pi-wallet', route: `${R}/tarifs`, descKey: 'PARAMETRES.DESC_TARIFS' },
      { labelKey: 'PARAMETRES.CARTE_REGLES_CAISSE', icon: 'pi-money-bill', route: `${R}/regles-caisse`, descKey: 'PARAMETRES.DESC_REGLES_CAISSE' },
    );
  }
  // A1a (2026-12-16) : le laboratoire autonome regle sa caisse ; ses prix sont ceux du plateau.
  if (type === 'LABORATOIRE') {
    argent.push({ labelKey: 'PARAMETRES.CARTE_REGLES_CAISSE', icon: 'pi-money-bill', route: `${R}/regles-caisse`, descKey: 'PARAMETRES.DESC_REGLES_CAISSE' });
  }
  // 2026-12-26 : l'assurance pour toute structure qui a une convention, centres,
  // postes et laboratoires compris.
  // R1 / R2 (2026-12-26) : le numero de reversement et les releves.
  if (type) argent.push({ labelKey: 'ARGENT.CARTE', icon: 'pi-wallet', route: `${R}/argent`, descKey: 'PARAMETRES.DESC_ARGENT' });
  if (hospitaliere || accueil || type === 'LABORATOIRE') argent.push({ labelKey: 'ADMIN_STRUCTURE.NAV_ASSURANCES', icon: 'pi-shield', route: `${R}/assurances`, descKey: 'PARAMETRES.DESC_ASSURANCES' });

  const enLigne: CarteParametre[] = accueil
    ? [{ labelKey: 'ADMIN_STRUCTURE.NAV_REGLAGES_TELE', icon: 'pi-video', route: `${R}/teleconsultation`, descKey: 'PARAMETRES.DESC_TELE' }]
    : [];

  const labo: CarteParametre[] = [];
  if (type && TYPES_AVEC_LABORATOIRE.includes(type)) {
    const L = type === 'LABORATOIRE' ? '/laboratoire' : '/hopital/laboratoire';
    labo.push({ labelKey: 'ADMIN_STRUCTURE.NAV_PLATEAU', icon: 'pi-th-large', route: `${L}/plateau-technique`, descKey: 'PARAMETRES.DESC_PLATEAU' });
  }

  const identite: CarteParametre[] = [
    { labelKey: 'PROFIL_STRUCTURE.NAV', icon: 'pi-id-card', route: `${R}/profil`, descKey: 'PARAMETRES.DESC_PROFIL' },
    { labelKey: 'APPARENCE.NAV', icon: 'pi-palette', route: `${R}/apparence`, descKey: 'PARAMETRES.DESC_APPARENCE' },
  ];
  // Lot C (2026-12-15) : ordonnances, recus, factures, comptes rendus. Le
  // laboratoire aussi depuis le 2026-12-16 : ses comptes rendus portent son
  // en-tete.
  if (accueil || type === 'LABORATOIRE') identite.push(ENTETE(R));

  return [
    groupe('IDENTITE', 'pi-id-card', identite),
    notifications(R),
    groupe('PUBLIC', 'pi-map', publique),
    groupe('ORGANISATION', 'pi-sitemap', organisation),
    groupe('ARGENT', 'pi-wallet', argent),
    groupe('EN_LIGNE', 'pi-video', enLigne),
    groupe('LABO', 'pi-filter', labo),
    groupe('SECURITE', 'pi-lock', [
      // Lot B (2026-12-15) : les connexions du personnel, comme a l'officine.
      { labelKey: 'PARAMETRES.CARTE_CONNEXIONS', icon: 'pi-shield', route: `${R}/connexions`, descKey: 'PARAMETRES.DESC_CONNEXIONS_ETABLISSEMENT' },
      // Lot C (2026-12-15) : les appareils ou son personnel est connecte.
      { labelKey: 'PARAMETRES.CARTE_APPAREILS', icon: 'pi-mobile', route: `${R}/appareils`, descKey: 'PARAMETRES.DESC_APPAREILS' },
      { labelKey: 'ADMIN_STRUCTURE.NAV_ACCES_URGENCE', icon: 'pi-unlock', route: `${R}/acces-urgence`, descKey: 'PARAMETRES.DESC_ACCES_URGENCE' },
      // 2026-12-28 : l'application d'authentification du personnel ; la carte
      // n'existe que si le super admin l'a deja exigee des directeurs.
      ...(securitePersonnel
        ? [{ labelKey: 'PARAMETRES.CARTE_SECURITE_CONNEXION', icon: 'pi-lock', route: `${R}/securite-connexion`, descKey: 'PARAMETRES.DESC_SECURITE_CONNEXION' }]
        : []),
    ]),
    donnees(R),
    groupe('DOSSIER', 'pi-folder-open', [
      { labelKey: 'ADMIN_STRUCTURE.NAV_DOSSIER', icon: 'pi-folder-open', route: `${R}/dossier`, descKey: 'PARAMETRES.DESC_DOSSIER' },
    ]),
  ].filter((g) => g.cartes.length > 0);
}

/** Les parametres d'une officine : ceux du titulaire. */
export function parametresPharmacie(): GroupeParametres[] {
  const P = '/pharmacien';
  return [
    groupe('IDENTITE', 'pi-id-card', [
      { labelKey: 'PROFIL_STRUCTURE.NAV', icon: 'pi-id-card', route: `${P}/profil`, descKey: 'PARAMETRES.DESC_PROFIL' },
      { labelKey: 'APPARENCE.NAV', icon: 'pi-palette', route: `${P}/apparence`, descKey: 'PARAMETRES.DESC_APPARENCE' },
      ENTETE(P),
    ]),
    notifications(P),
    groupe('PUBLIC', 'pi-map', [
      { labelKey: 'PHARMACIEN.NAV_HORAIRES', icon: 'pi-clock', route: `${P}/horaires`, descKey: 'PARAMETRES.DESC_HORAIRES' },
      { labelKey: 'PHARMACIEN.NAV_POSITION', icon: 'pi-map-marker', route: `${P}/position`, descKey: 'PARAMETRES.DESC_POSITION' },
    ]),
    groupe('ORGANISATION', 'pi-sitemap', [
      { labelKey: 'PARAMETRES.CARTE_EQUIPES', icon: 'pi-moon', route: `${P}/equipes`, descKey: 'PARAMETRES.DESC_EQUIPES' },
    ]),
    // Lot B (2026-12-15) : le seuil d'un produit nouveau et le delai de peremption.
    groupe('STOCK', 'pi-box', [
      { labelKey: 'PARAMETRES.CARTE_SEUILS', icon: 'pi-bell', route: `${P}/seuils`, descKey: 'PARAMETRES.DESC_SEUILS' },
    ]),
    groupe('ARGENT', 'pi-wallet', [
      { labelKey: 'ARGENT.CARTE', icon: 'pi-wallet', route: `${P}/argent`, descKey: 'PARAMETRES.DESC_ARGENT' },
      { labelKey: 'PHARMACIEN.NAV_ASSURANCES', icon: 'pi-shield', route: `${P}/assurances`, descKey: 'PARAMETRES.DESC_ASSURANCES' },
    ]),
    groupe('SECURITE', 'pi-lock', [
      { labelKey: 'PHARMACIEN.NAV_CONNEXIONS', icon: 'pi-shield', route: `${P}/connexions`, descKey: 'PARAMETRES.DESC_CONNEXIONS' },
      { labelKey: 'PARAMETRES.CARTE_APPAREILS', icon: 'pi-mobile', route: `${P}/appareils`, descKey: 'PARAMETRES.DESC_APPAREILS' },
    ]),
    donnees(P),
    groupe('DOSSIER', 'pi-folder-open', [
      { labelKey: 'PHARMACIEN.NAV_DOSSIER', icon: 'pi-folder', route: `${P}/dossier`, descKey: 'PARAMETRES.DESC_DOSSIER' },
    ]),
  ];
}

/** Les parametres d'un assureur. */
export function parametresAssureur(): GroupeParametres[] {
  return [
    groupe('IDENTITE', 'pi-id-card', [
      { labelKey: 'PROFIL_STRUCTURE.NAV', icon: 'pi-id-card', route: '/assureur/profil', descKey: 'PARAMETRES.DESC_PROFIL' },
      { labelKey: 'APPARENCE.NAV', icon: 'pi-palette', route: '/assureur/apparence', descKey: 'PARAMETRES.DESC_APPARENCE' },
    ]),
    notifications('/assureur'),
    groupe('SECURITE', 'pi-lock', [
      { labelKey: 'PARAMETRES.CARTE_APPAREILS', icon: 'pi-mobile', route: '/assureur/appareils', descKey: 'PARAMETRES.DESC_APPAREILS' },
    ]),
    donnees('/assureur'),
  ];
}

/** Toutes les cartes a plat : le fil d'Ariane du haut de page les lit. */
export function entreesParametres(groupes: readonly GroupeParametres[]): EntreeNav[] {
  return groupes.flatMap((g) => g.cartes.map(({ labelKey, icon, route }) => ({ labelKey, icon, route })));
}
