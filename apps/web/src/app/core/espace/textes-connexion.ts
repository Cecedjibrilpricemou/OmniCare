// core/espace/textes-connexion.ts — la page de connexion de chaque espace.
//
// Le contenu dit dans quel espace on se trouve (decision du 2026-11-22), et
// depuis le 2026-11-23 l'habillage aussi : on reconnait l'espace d'un coup
// d'oeil, avant meme de lire.
//   - partage : le front-office et la V1, formulaire a gauche, panneau vert
//     et photo a droite ;
//   - nuit : l'espace pro et le back-office, fond presque noir et arc
//     lumineux, ni photo ni slogan ; en bleu pour l'espace pro, en vert pour
//     le back-office (la teinte).
// La V1 garde ses textes jusqu'a la bascule.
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
  /** La mise en page de l'ecran : voir l'en-tete. */
  habillage: HabillageConnexion;
  /** Les couleurs : le vert de la marque, ou le bleu de l'espace pro. */
  teinte: 'vert' | 'bleu';
  /** L'icone devant le message sous la carte (habillage nuit). */
  panneauIcone: string | null;
}

export type HabillageConnexion = 'partage' | 'nuit';

const V1: TextesConnexion = {
  titre: 'AUTH.LOGIN.TITLE',
  sousTitre: 'AUTH.LOGIN.SUBTITLE',
  identifiant: 'AUTH.LOGIN.IDENTIFIANT',
  identifiantExemple: 'AUTH.LOGIN.IDENTIFIANT_PLACEHOLDER',
  identifiantAide: 'AUTH.LOGIN.IDENTIFIANT_HINT',
  panneauTitre: 'AUTH.VISUAL.TITLE',
  panneauTexte: 'AUTH.VISUAL.TEXT',
  panneauPoints: ['AUTH.VISUAL.POINT_1', 'AUTH.VISUAL.POINT_2', 'AUTH.VISUAL.POINT_3'],
  habillage: 'partage',
  teinte: 'vert',
  panneauIcone: null,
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
    // Un message court, sans pastilles, comme le back-office (2026-11-23).
    panneauPoints: [],
    habillage: 'nuit',
    teinte: 'bleu',
    panneauIcone: 'pi pi-briefcase',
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
    habillage: 'nuit',
    teinte: 'vert',
    panneauIcone: 'pi pi-lock',
  },
};
