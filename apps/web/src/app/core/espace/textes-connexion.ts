// core/espace/textes-connexion.ts — la page de connexion de chaque espace.
//
// Meme presentation partout ; le contenu dit dans quel espace on se trouve
// (decision du 2026-11-22). Le back-office est volontairement sobre : ni
// photo, ni slogan - l'administrateur reconnait d'un coup d'oeil qu'il est au
// bon endroit. La V1 garde ses textes jusqu'a la bascule.
//
// Les cles sont ecrites en entier : les gardes de traduction les retrouvent.
import type { EspaceApplication } from './espace-application';

export interface TextesConnexion {
  titre: string;
  sousTitre: string;
  identifiant: string;
  identifiantExemple: string;
  identifiantAide: string;
  /** Le panneau de droite. */
  panneauTitre: string;
  panneauTexte: string;
  /** Trois points sous le message, ou aucun. */
  panneauPoints: readonly string[];
  /** Sans photo ni pastilles : le back-office. */
  panneauSobre: boolean;
}

const V1: TextesConnexion = {
  titre: 'AUTH.LOGIN.TITLE',
  sousTitre: 'AUTH.LOGIN.SUBTITLE',
  identifiant: 'AUTH.LOGIN.IDENTIFIANT',
  identifiantExemple: 'AUTH.LOGIN.IDENTIFIANT_PLACEHOLDER',
  identifiantAide: 'AUTH.LOGIN.IDENTIFIANT_HINT',
  panneauTitre: 'AUTH.VISUAL.TITLE',
  panneauTexte: 'AUTH.VISUAL.TEXT',
  panneauPoints: ['AUTH.VISUAL.POINT_1', 'AUTH.VISUAL.POINT_2', 'AUTH.VISUAL.POINT_3'],
  panneauSobre: false,
};

export const TEXTES_CONNEXION: Readonly<Record<EspaceApplication, TextesConnexion>> = {
  v1: V1,
  front: {
    ...V1,
    titre: 'AUTH.ESPACE.FRONT_TITRE',
    sousTitre: 'AUTH.ESPACE.FRONT_SOUS_TITRE',
    identifiant: 'AUTH.ESPACE.FRONT_IDENTIFIANT',
    identifiantExemple: 'AUTH.ESPACE.FRONT_IDENTIFIANT_EXEMPLE',
    identifiantAide: 'AUTH.ESPACE.FRONT_IDENTIFIANT_AIDE',
  },
  pro: {
    titre: 'AUTH.ESPACE.PRO_TITRE',
    sousTitre: 'AUTH.ESPACE.PRO_SOUS_TITRE',
    identifiant: 'AUTH.ESPACE.PRO_IDENTIFIANT',
    identifiantExemple: 'AUTH.ESPACE.PRO_IDENTIFIANT_EXEMPLE',
    identifiantAide: 'AUTH.ESPACE.PRO_IDENTIFIANT_AIDE',
    panneauTitre: 'AUTH.ESPACE.PRO_PANNEAU_TITRE',
    panneauTexte: 'AUTH.ESPACE.PRO_PANNEAU_TEXTE',
    panneauPoints: ['AUTH.ESPACE.PRO_POINT_1', 'AUTH.ESPACE.PRO_POINT_2', 'AUTH.ESPACE.PRO_POINT_3'],
    panneauSobre: false,
  },
  admin: {
    titre: 'AUTH.ESPACE.ADMIN_TITRE',
    sousTitre: 'AUTH.ESPACE.ADMIN_SOUS_TITRE',
    identifiant: 'AUTH.ESPACE.ADMIN_IDENTIFIANT',
    identifiantExemple: 'AUTH.ESPACE.ADMIN_IDENTIFIANT_EXEMPLE',
    identifiantAide: 'AUTH.ESPACE.ADMIN_IDENTIFIANT_AIDE',
    panneauTitre: 'AUTH.ESPACE.ADMIN_PANNEAU_TITRE',
    panneauTexte: 'AUTH.ESPACE.ADMIN_PANNEAU_TEXTE',
    panneauPoints: [],
    panneauSobre: true,
  },
};
