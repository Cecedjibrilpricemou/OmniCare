// packages/shared-types/src/textes-site.ts
//
// Les regles d'un texte d'ecran change par le super-admin (2026-12-12).
//
// **Une seule implementation, des deux cotes.** L'ecran les applique pour
// expliquer tout de suite ce qui ne va pas ; l'API les applique de nouveau,
// car c'est elle qui enregistre. Deux copies divergeraient en silence.
import { liensInterdits } from './texte-riche';

/** Les langues des textes. */
export const LANGUES_TEXTES_SITE = ['fr', 'en'] as const;
export type LangueTexteSite = (typeof LANGUES_TEXTES_SITE)[number];

/**
 * Le nom d'un texte : `PUBLIC.FAQ.CARE.Q2.ANSWER`. Une section en majuscules,
 * puis au moins un niveau.
 */
export const CLE_TEXTE_SITE = /^[A-Z][A-Z0-9_]*(\.[A-Za-z0-9_]+)+$/;
export const CLE_TEXTE_SITE_MAX = 200;

/**
 * Un texte d'origine de cette longueur au plus est un texte court : bouton,
 * menu, titre, etiquette. Il reste court, sinon il casse l'ecran.
 */
export const TEXTE_COURT_ORIGINE = 60;
export const TEXTE_COURT_MAX = 120;
/** Les textes longs : paragraphes, aides, reponses de la FAQ. */
export const TEXTE_LONG_MAX = 5000;

/** Les valeurs qui changent dans un texte : `{{numero}}`. */
const VALEUR = /\{\{\s*(\w+)\s*\}\}/g;
/** Une balise : `<b>`, `</p>`, `<!--`. Le texte reste du texte simple. */
const BALISE = /<\s*[a-zA-Z!/]/;

export type ErreurTexteSite =
  | { code: 'VIDE' }
  | { code: 'BALISE' }
  | { code: 'TROP_LONG'; max: number }
  | { code: 'VALEUR_MANQUANTE'; valeurs: string[] }
  | { code: 'VALEUR_INCONNUE'; valeurs: string[] }
  | { code: 'LIEN_INTERDIT'; liens: string[] };

/** Les noms des valeurs d'un texte, sans doublon, dans l'ordre. */
export function valeursDuTexte(texte: string): string[] {
  return [...new Set([...texte.matchAll(VALEUR)].map((m) => m[1]!))];
}

/** Un texte mis en forme (lot B) a toujours la place d'un texte long. */
export function longueurMaxTexteSite(origine: string, riche = false): number {
  return !riche && origine.length <= TEXTE_COURT_ORIGINE ? TEXTE_COURT_MAX : TEXTE_LONG_MAX;
}

/**
 * Ce qui empeche de publier ce texte, ou `null` s'il peut l'etre.
 *
 *   - vide : on remet le texte d'origine, on ne publie pas un blanc ;
 *   - une balise : refusee, le texte s'affiche tel quel ;
 *   - trop long pour sa place ;
 *   - une valeur du texte d'origine manque (`{{numero}}`) : l'ecran ne
 *     montrerait plus le numero ;
 *   - une valeur inconnue : elle s'afficherait telle quelle, `{{nom}}` ;
 *   - dans un texte mis en forme, un lien vers une adresse non sure.
 */
export function erreurTexteSite(origine: string, valeur: string, riche = false): ErreurTexteSite | null {
  const texte = valeur.trim();
  if (!texte) return { code: 'VIDE' };
  if (BALISE.test(texte)) return { code: 'BALISE' };
  const max = longueurMaxTexteSite(origine, riche);
  if (texte.length > max) return { code: 'TROP_LONG', max };
  const attendues = valeursDuTexte(origine);
  const presentes = valeursDuTexte(texte);
  const manquantes = attendues.filter((v) => !presentes.includes(v));
  if (manquantes.length) return { code: 'VALEUR_MANQUANTE', valeurs: manquantes };
  const inconnues = presentes.filter((v) => !attendues.includes(v));
  if (inconnues.length) return { code: 'VALEUR_INCONNUE', valeurs: inconnues };
  if (riche) {
    const liens = liensInterdits(texte);
    if (liens.length) return { code: 'LIEN_INTERDIT', liens };
  }
  return null;
}
