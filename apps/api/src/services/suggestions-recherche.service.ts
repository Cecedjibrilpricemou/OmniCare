// services/suggestions-recherche.service.ts
// Les propositions de la recherche publique, pendant la frappe (2026-12-26).
//
// Des la deuxieme lettre : les produits et les structures dont le nom commence
// par ce qui est tape, ou le contient. Quand rien ne correspond, c'est souvent
// une faute de frappe (« paracetmol », « clinik ») : on propose alors les noms
// les plus proches, et l'ecran dit que le nom saisi n'existe pas.
//
// **Rien n'est journalise**, comme la recherche de produits : ce qu'une
// personne cherche en pharmacie revele souvent ce dont elle souffre.
//
// Les noms sont gardes en memoire quelques minutes. Chaque lettre tapee
// declenche une demande : relire le catalogue a chaque fois couterait une
// requete lourde pour une liste qui change quelques fois par jour.
import type { SuggestionRechercheView, SuggestionsRechercheView, PorteeSuggestions } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { normaliserPourEmpreinte } from '../utils/encryption.utils';

/** Combien de temps la liste des noms reste en memoire. */
const DUREE_CACHE_MS = 5 * 60_000;
/** Ce que la liste deroulante montre au plus. */
const SUGGESTIONS_MAX = 8;
/** Au plus, par sorte, quand on cherche dans les deux. */
const PAR_SORTE_MAX = 5;
/** Les noms proches proposes apres une faute de frappe. */
const PROCHES_MAX = 5;
/** En dessous, une faute de frappe ne se distingue pas d'un autre mot. */
const LONGUEUR_MIN_PROCHE = 3;

/**
 * Les structures qu'un visiteur peut chercher : celles qui recoivent du
 * public. Une compagnie d'assurance n'a pas de page a ouvrir.
 */
const TYPES_PUBLICS = ['POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE', 'PHARMACIE', 'LABORATOIRE'] as const;

interface Candidat {
  vue: SuggestionRechercheView;
  /** Le nom normalise : sans accents, en minuscules, espaces reduits. */
  cle: string;
  mots: string[];
}

let cache: { expireLe: number; produits: Candidat[]; structures: Candidat[] } | null = null;

/** Pour les tests, et apres un changement qu'on veut voir tout de suite. */
export function viderCacheSuggestions(): void {
  cache = null;
}

function candidat(vue: SuggestionRechercheView): Candidat {
  const cle = normaliserPourEmpreinte(vue.libelle);
  return { vue, cle, mots: cle.split(' ').filter(Boolean) };
}

async function chargerCandidats(): Promise<{ produits: Candidat[]; structures: Candidat[] }> {
  if (cache && cache.expireLe > Date.now()) return cache;

  const [medicaments, structures] = await Promise.all([
    // Les memes produits que la recherche publique : actifs, non reglementes,
    // et en stock dans au moins une officine ouverte. Proposer un nom qui
    // ne mene a aucune pharmacie ferait chercher pour rien.
    prisma.medicament.findMany({
      where: {
        estActif: true,
        estReglemente: false,
        stocks: { some: { quantite: { gt: 0 }, structure: { is: { type: 'PHARMACIE', estActive: true } } } },
      },
      select: { libelle: true, nomCommercial: true, dci: true },
    }),
    prisma.structureSante.findMany({
      where: { estActive: true, supprimeeLe: null, type: { in: [...TYPES_PUBLICS] } },
      select: { id: true, nom: true, type: true, prefecture: true },
    }),
  ]);

  // Un produit se cherche par son libelle ou par son nom commercial. Deux
  // officines qui vendent le meme produit ne font qu'une proposition.
  const vus = new Set<string>();
  const produits: Candidat[] = [];
  for (const m of medicaments) {
    for (const nom of [m.libelle, m.nomCommercial]) {
      const libelle = (nom ?? '').trim();
      if (!libelle) continue;
      const c = candidat({ type: 'PRODUIT', libelle, id: null, typeStructure: null, detail: m.dci?.trim() || null });
      if (vus.has(c.cle)) continue;
      vus.add(c.cle);
      produits.push(c);
    }
  }

  const lieux: Candidat[] = structures.map((s) =>
    candidat({ type: 'STRUCTURE', libelle: s.nom.trim(), id: s.id, typeStructure: s.type, detail: s.prefecture?.trim() || null }),
  );

  cache = { expireLe: Date.now() + DUREE_CACHE_MS, produits, structures: lieux };
  return cache;
}

/**
 * Le rang d'un nom qui correspond : 0 il commence par la saisie, 1 un de ses
 * mots commence par chaque mot saisi, 2 il la contient. Null : pas de
 * correspondance.
 */
function rang(c: Candidat, q: string, motsQ: string[]): number | null {
  if (c.cle.startsWith(q)) return 0;
  if (motsQ.every((w) => c.mots.some((m) => m.startsWith(w)))) return 1;
  if (c.cle.includes(q)) return 2;
  return null;
}

/**
 * La distance entre deux mots : les lettres a ajouter, retirer, remplacer
 * ou intervertir (« paracteamol »). Arretee des qu'elle depasse `plafond` :
 * on ne cherche que les noms proches.
 */
export function distance(a: string, b: string, plafond: number): number {
  if (Math.abs(a.length - b.length) > plafond) return plafond + 1;
  const n = a.length;
  const m = b.length;
  let avant = new Array<number>(m + 1).fill(0);
  let ligne = Array.from({ length: m + 1 }, (_, j) => j);
  let courante = new Array<number>(m + 1).fill(0);
  let minimumPrecedent = 0;
  for (let i = 1; i <= n; i++) {
    courante[0] = i;
    let minimum = courante[0];
    for (let j = 1; j <= m; j++) {
      const cout = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(ligne[j]! + 1, courante[j - 1]! + 1, ligne[j - 1]! + cout);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, avant[j - 2]! + 1);
      }
      courante[j] = d;
      if (d < minimum) minimum = d;
    }
    // Une interversion lit deux lignes en arriere : on n'abandonne que si les
    // deux dernieres lignes depassent deja le plafond.
    if (minimum > plafond && minimumPrecedent > plafond) return plafond + 1;
    minimumPrecedent = minimum;
    [avant, ligne, courante] = [ligne, courante, avant];
  }
  return ligne[m]!;
}

/** L'ecart tolere : une faute pour un mot court, trois pour un long. */
function plafondPour(q: string): number {
  if (q.length <= 4) return 1;
  if (q.length <= 7) return 2;
  return 3;
}

/**
 * A quelle distance un nom est de la saisie. On compare aussi le debut du
 * nom et de chacun de ses mots : la saisie est souvent un debut de nom mal
 * tape (« paracet » pour « paracetamol »).
 */
function ecart(c: Candidat, q: string, plafond: number): number {
  let meilleur = plafond + 1;
  for (const cible of [c.cle, ...c.mots]) {
    for (const forme of [cible, cible.slice(0, q.length)]) {
      const d = distance(q, forme, Math.min(plafond, meilleur - 1));
      if (d < meilleur) meilleur = d;
      if (meilleur === 0) return 0;
    }
  }
  return meilleur;
}

function parLongueur(a: Candidat, b: Candidat): number {
  return a.vue.libelle.length - b.vue.libelle.length || a.vue.libelle.localeCompare(b.vue.libelle, 'fr');
}

export async function suggererRecherche(saisie: string, portee: PorteeSuggestions = 'tout'): Promise<SuggestionsRechercheView> {
  const q = normaliserPourEmpreinte(saisie);
  if (q.length < 2) return { trouve: false, suggestions: [] };
  const motsQ = q.split(' ').filter(Boolean);

  const { produits, structures } = await chargerCandidats();
  const sortes: Candidat[][] = [];
  if (portee !== 'structures') sortes.push(produits);
  if (portee !== 'produits') sortes.push(structures);
  const parSorte = sortes.length > 1 ? PAR_SORTE_MAX : SUGGESTIONS_MAX;

  // 1. Les noms qui correspondent.
  const trouves = sortes.flatMap((liste) =>
    liste
      .map((c) => ({ c, r: rang(c, q, motsQ) }))
      .filter((x): x is { c: Candidat; r: number } => x.r !== null)
      .sort((a, b) => a.r - b.r || parLongueur(a.c, b.c))
      .slice(0, parSorte),
  );
  if (trouves.length > 0) {
    const suggestions = trouves
      .sort((a, b) => a.r - b.r || parLongueur(a.c, b.c))
      .slice(0, SUGGESTIONS_MAX)
      .map((x) => x.c.vue);
    return { trouve: true, suggestions };
  }

  // 2. Rien : une faute de frappe ? Les noms les plus proches.
  if (q.length < LONGUEUR_MIN_PROCHE) return { trouve: false, suggestions: [] };
  const plafond = plafondPour(q);
  const proches = sortes
    .flat()
    .map((c) => ({ c, d: ecart(c, q, plafond) }))
    .filter((x) => x.d <= plafond)
    .sort((a, b) => a.d - b.d || parLongueur(a.c, b.c))
    .slice(0, PROCHES_MAX)
    .map((x) => x.c.vue);
  return { trouve: false, suggestions: proches };
}
