// src/services/rapprochement-produit.service.ts
//
// Le nom lu sur une facture, rapproche d'un produit du catalogue.
//
// Une facture ecrit « AMOXICILLINE 500MG GEL B/12 », le catalogue
// « Amoxicilline 500 mg gelule » ; la lecture d'une photo ajoute ses fautes
// (« Paracetamo1 »). On compare des mots et des fragments de trois lettres,
// sans accents ni casse, et on dit **a quel point** on est sur : un produit
// mal rapproche entre en stock sous le mauvais nom, ce qui est pire qu'une
// ligne a choisir a la main.
//
// Pur : le catalogue est passe en parametre.
import { normaliser } from './analyse-facture.service';

export interface ProduitCatalogue {
  id: string;
  libelle: string;
  dci?: string | null;
  nomCommercial?: string | null;
  dosage?: string | null;
  forme?: string | null;
}

export interface Rapprochement {
  idMedicament: string | null;
  score: number;
  /** Vrai quand le choix merite d'etre verifie : score moyen, ou un second trop proche. */
  incertain: boolean;
}

/** Au-dessous, on ne propose rien : le pharmacien choisit. */
export const SEUIL_PROPOSITION = 0.45;
/** Au-dessus, et sans concurrent proche, le choix est sur. */
export const SEUIL_SUR = 0.7;
const ECART_MIN = 0.08;

/** Les mots qui ne distinguent pas un produit d'un autre sur une facture. */
const MOTS_VIDES = new Set([
  'de', 'du', 'la', 'le', 'les', 'et', 'en', 'pour', 'avec', 'b', 'bt', 'bte', 'boite', 'x', 'cp', 'cpr', 'comprime', 'comprimes',
  'gel', 'gelule', 'gelules', 'sirop', 'sol', 'solution', 'inj', 'injectable', 'fl', 'flacon', 'tb', 'tube', 'sachet', 'sachets',
]);

/** « 500 mg » et « 500mg » sont le meme mot. */
export function motsDe(texte: string): string[] {
  return normaliser(texte)
    // Le conditionnement (« boite de 24 », « B/12 », « x30 ») n'est pas un
    // dosage : compte comme tel, il contredisait le « 20/120 mg » du catalogue
    // et le produit n'etait plus reconnu (constate le 2026-12-02).
    .replace(/\b(?:boites?|btes?|bt|b|flacons?|fl|sachets?|tubes?|plaquettes?|blisters?|ampoules?|cartons?|paquets?|pots?)\s*(?:de|\/|x)?\s*\d+\b/g, ' ')
    .replace(/\bx\s*\d+\b/g, ' ')
    .replace(/(\d)\s+(mg|g|ml|mcg|ui|%)\b/g, '$1$2')
    .replace(/[^a-z0-9%]+/g, ' ')
    .split(' ')
    .filter((m) => m.length >= 2 && !MOTS_VIDES.has(m));
}

function trigrammes(texte: string): Set<string> {
  const t = ` ${texte} `;
  const s = new Set<string>();
  for (let i = 0; i + 3 <= t.length; i++) s.add(t.slice(i, i + 3));
  return s;
}

function dice<T>(a: Set<T>, b: Set<T>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let commun = 0;
  for (const x of a) if (b.has(x)) commun++;
  return (2 * commun) / (a.size + b.size);
}

/**
 * La ressemblance entre un nom lu et un nom du catalogue, de 0 a 1.
 *
 * Les mots du catalogue retrouves comptent plus que l'inverse : une ligne de
 * facture porte souvent plus que le nom (conditionnement, code), rarement
 * moins. Les fragments de trois lettres rattrapent les fautes de lecture.
 */
export function ressemblance(lu: string, candidat: string): number {
  const ml = motsDe(lu);
  const mc = motsDe(candidat);
  if (ml.length === 0 || mc.length === 0) return 0;
  const tl = trigrammes(ml.join(' '));
  const parMot = mc.filter((m) => ml.includes(m) || [...trigrammes(m)].filter((t) => tl.has(t)).length / trigrammes(m).size >= 0.75).length / mc.length;
  const global = dice(tl, trigrammes(mc.join(' ')));
  // Un dosage different (500mg contre 1g) n'est pas le meme produit.
  const dosagesLus = ml.filter((m) => /^\d/.test(m));
  const dosagesCandidat = mc.filter((m) => /^\d/.test(m));
  const conflit = dosagesLus.length > 0 && dosagesCandidat.length > 0 && !dosagesCandidat.some((d) => dosagesLus.includes(d));
  const score = 0.6 * parMot + 0.4 * global;
  return conflit ? score * 0.5 : score;
}

/**
 * Les noms sous lesquels un produit peut figurer sur une facture, chacun avec
 * son poids. **Le nom du produit passe avant celui de sa molecule** : une
 * facture qui ecrit « Amoxicilline 500 mg » designe le produit de ce nom, pas
 * le Clamoxyl qui contient la meme molecule (constate le 2026-11-21).
 */
function nomsDe(p: ProduitCatalogue): { nom: string; poids: number }[] {
  const suffixe = [p.dosage, p.forme].filter(Boolean).join(' ');
  const completer = (n: string) => (suffixe && !normaliser(n).includes(normaliser(p.dosage ?? '')) ? `${n} ${suffixe}` : n);
  return [
    { nom: p.libelle, poids: 1 },
    { nom: p.nomCommercial, poids: 1 },
    { nom: p.dci, poids: 0.9 },
  ]
    .filter((x): x is { nom: string; poids: number } => !!x.nom && x.nom.trim().length > 0)
    .map((x) => ({ nom: completer(x.nom), poids: x.poids }));
}

export function rapprocher(lu: string, catalogue: ProduitCatalogue[]): Rapprochement {
  let premier = { id: null as string | null, score: 0 };
  let second = 0;
  for (const p of catalogue) {
    const s = Math.max(...nomsDe(p).map((n) => ressemblance(lu, n.nom) * n.poids), 0);
    if (s > premier.score) {
      second = premier.score;
      premier = { id: p.id, score: s };
    } else if (s > second) {
      second = s;
    }
  }
  if (premier.score < SEUIL_PROPOSITION) return { idMedicament: null, score: premier.score, incertain: true };
  return {
    idMedicament: premier.id,
    score: premier.score,
    incertain: premier.score < SEUIL_SUR || premier.score - second < ECART_MIN,
  };
}
