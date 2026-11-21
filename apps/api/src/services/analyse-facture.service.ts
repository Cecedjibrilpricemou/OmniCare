// src/services/analyse-facture.service.ts
//
// Du texte d'une facture fournisseur aux champs de l'approvisionnement.
//
// Le texte vient de la lecture locale (photo lue par Tesseract, ou texte d'un
// PDF) : il est bruite, les colonnes sont collees, les milliers coupes en deux
// (« 12 500 » lu comme « 12 » puis « 500 »). Ce fichier fait de son mieux et
// **dit ce dont il n'est pas sur** : rien de ce qu'il rend n'entre en stock
// sans que le pharmacien l'ait relu (decision du 2026-11-21).
//
// Tout est pur et teste a part : aucune base, aucun fichier.

export interface LigneLue {
  libelle: string;
  quantite: number | null;
  numeroLot: string | null;
  /** AAAA-MM-JJ. */
  datePeremption: string | null;
  prixAchatGnf: number | null;
  /** Vrai quand quantite x prix retombe sur le montant de la ligne. */
  montantVerifie: boolean;
  /** Vrai quand la quantite n'a pas ete lue mais deduite : montant / prix. */
  quantiteDeduite: boolean;
}

export interface FactureLue {
  fournisseur: string | null;
  numeroFacture: string | null;
  /** AAAA-MM-JJ. */
  dateFacture: string | null;
  lignes: LigneLue[];
}

/** Sans accents ni casse : « Désignation » et « DESIGNATION » sont le meme mot. */
export function normaliser(v: string): string {
  return v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Les lignes qui ne sont pas des produits : en-tetes, totaux, coordonnees. */
const HORS_PRODUIT =
  /\b(total|sous[- ]?total|montant|tva|net a payer|a payer|remise|acompte|page|tel|telephone|fax|rccm|nif|adresse|email|e-mail|site|banque|compte|iban|facture|date|client|designation|libelle|qte|quantite|prix unitaire|merci|signature|cachet|conakry|guinee|bp)\b/;

const MOIS = 12;

function deuxChiffres(n: number): string {
  return String(n).padStart(2, '0');
}

function dernierJourDuMois(annee: number, mois: number): number {
  return new Date(Date.UTC(annee, mois, 0)).getUTCDate();
}

function annee4(a: string): number {
  const n = Number(a);
  return a.length === 2 ? 2000 + n : n;
}

/** Une date complete (« 12/11/2026 », « 2026-11-12 », « 12.11.26 »), ou rien. */
export function lireDate(texte: string): string | null {
  const iso = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(texte);
  if (iso) return dateValide(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const fr = /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})\b/.exec(texte);
  if (fr) return dateValide(annee4(fr[3]!), Number(fr[2]), Number(fr[1]));
  return null;
}

function dateValide(annee: number, mois: number, jour: number): string | null {
  if (mois < 1 || mois > MOIS || jour < 1 || jour > dernierJourDuMois(annee, mois)) return null;
  if (annee < 2000 || annee > 2100) return null;
  return `${annee}-${deuxChiffres(mois)}-${deuxChiffres(jour)}`;
}

/**
 * Une peremption : souvent « 11/2027 » ou « 11/27 », parfois une date
 * complete. Un mois seul vaut **le dernier jour** de ce mois : c'est jusque-la
 * que le produit est bon.
 */
export function lirePeremption(texte: string): { date: string; brut: string } | null {
  const complete = /\b\d{1,2}[/.\-]\d{1,2}[/.\-](?:\d{4}|\d{2})\b|\b20\d{2}-\d{1,2}-\d{1,2}\b/.exec(texte);
  if (complete) {
    const d = lireDate(complete[0]);
    if (d) return { date: d, brut: complete[0] };
  }
  const mois = /\b(\d{1,2})[/.\-](20\d{2}|\d{2})\b/.exec(texte);
  if (mois) {
    const m = Number(mois[1]);
    const a = annee4(mois[2]!);
    if (m >= 1 && m <= MOIS && a >= 2000 && a <= 2100) {
      return { date: `${a}-${deuxChiffres(m)}-${deuxChiffres(dernierJourDuMois(a, m))}`, brut: mois[0] };
    }
  }
  return null;
}

/** Un dosage (« 500mg », « 10 ml », « 5% ») fait partie du nom du produit, pas des colonnes. */
const DOSAGE = /^\d+(?:[.,]\d+)?(?:mg|g|ml|mcg|µg|ui|%|l|kg)$/i;
/** Un conditionnement (« B/12 », « x30 ») aussi. */
const CONDITIONNEMENT = /^(?:b|bt|bte|boite|x|fl|cp|tb)[/.]?\d+$/i;

/** Un numero de lot : apres « lot », ou un melange de lettres et de chiffres. */
function lireLot(ligne: string): { lot: string; brut: string } | null {
  const apres = /\blot\s*(?:n[°o]\.?)?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/]{2,19})/i.exec(ligne);
  if (apres) return { lot: apres[1]!.toUpperCase(), brut: apres[0] };
  for (const mot of ligne.split(/\s+/)) {
    const m = mot.replace(/[,;:|]+$/, '');
    if (m.length < 4 || m.length > 15) continue;
    if (DOSAGE.test(m) || CONDITIONNEMENT.test(m)) continue;
    if (/[a-z]/i.test(m) && /\d/.test(m) && /^[A-Z0-9\-]+$/i.test(m) && /[A-Z]/.test(m)) {
      return { lot: m.toUpperCase(), brut: mot };
    }
  }
  return null;
}

/**
 * Les nombres d'une ligne, separateurs de milliers compris : « 12 500 »,
 * « 12.500 », « 12,500 » valent 12500. Le francs guineen n'a pas de
 * centimes : une virgule suivie de deux chiffres est arrondie.
 */
export function groupesDeChiffres(texte: string): string[] {
  return texte.match(/\d+(?:[.,]\d+)*/g) ?? [];
}

function versNombre(groupe: string): number {
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(groupe)) return Number(groupe.replace(/[.,]/g, ''));
  return Math.round(Number(groupe.replace(',', '.')));
}

/**
 * Toutes les facons de recoller des milliers coupes par un espace : « 12 500 »
 * peut etre 12 et 500, ou 12500. Un groupe de trois chiffres exactement peut
 * se rattacher a celui qui le precede.
 */
function segmentations(groupes: string[]): number[][] {
  const resultats: number[][] = [];
  const parcourir = (i: number, courant: number[]) => {
    if (resultats.length > 64) return;
    if (i >= groupes.length) {
      resultats.push(courant);
      return;
    }
    let valeur = groupes[i]!;
    // « 000 » ou « 050 » ne commencent pas un nombre : ce sont des milliers
    // detaches du precedent. Sans cette regle, « 6 45 000 270 000 » se lisait
    // 6 x 45 = 270 (« 000 270 »), et le prix tombait a 45.
    if (/^0\d/.test(valeur)) return;
    parcourir(i + 1, [...courant, versNombre(valeur)]);
    for (let j = i + 1; j < groupes.length && /^\d{3}$/.test(groupes[j]!); j++) {
      valeur += groupes[j];
      parcourir(j + 1, [...courant, Number(valeur.replace(/[.,]/g, ''))]);
    }
  };
  parcourir(0, []);
  return resultats;
}

/**
 * La quantite, le prix unitaire et le montant d'une ligne. Une facture range
 * ses colonnes dans cet ordre ; on cherche trois nombres consecutifs ou
 * quantite x prix = montant, a 1 % pres. A defaut, la premiere valeur entiere
 * raisonnable est la quantite et la suivante le prix, sans verification.
 */
export function lireColonnes(groupes: string[]): { quantite: number | null; prix: number | null; verifie: boolean; deduite: boolean } {
  const toutes = segmentations(groupes);
  for (const nombres of toutes) {
    for (let i = 0; i + 2 < nombres.length; i++) {
      const [q, p, m] = [nombres[i]!, nombres[i + 1]!, nombres[i + 2]!];
      if (q > 0 && q <= 100_000 && p > 0 && m > 0 && Math.abs(q * p - m) <= Math.max(1, m * 0.01)) {
        return { quantite: q, prix: p, verifie: true, deduite: false };
      }
    }
  }
  // Une colonne etroite - la quantite - se perd souvent a la lecture d'une
  // photo : « 1 200 60 000 ». Si le montant est un multiple exact du prix, la
  // quantite s'en deduit. On prefere la lecture la plus recollee : « 12 500
  // 250 000 » donne 20 x 12 500, pas 500 x 500.
  // Seulement quand des milliers ont ete recolles : c'est le signe d'une
  // colonne d'argent. « 10 3500 » est une quantite et un prix, pas 350 x 10.
  const parLongueur = [...toutes].filter((n) => n.length < groupes.length).sort((a, b) => a.length - b.length);
  for (const nombres of parLongueur) {
    for (let i = nombres.length - 2; i >= 0; i--) {
      const [p, m] = [nombres[i]!, nombres[i + 1]!];
      if (p > 1 && m > p && m % p === 0 && m / p <= 100_000) {
        return { quantite: m / p, prix: p, verifie: false, deduite: true };
      }
    }
  }
  const nombres = groupes.map(versNombre);
  const iq = nombres.findIndex((n) => n > 0 && n <= 100_000);
  if (iq < 0) return { quantite: null, prix: null, verifie: false, deduite: false };
  const prix = nombres.slice(iq + 1).find((n) => n > 0) ?? null;
  return { quantite: nombres[iq]!, prix, verifie: false, deduite: false };
}

/** Une ligne de produit : des lettres (un nom) et au moins un nombre. */
function estLigneProduit(ligne: string): boolean {
  const bas = normaliser(ligne);
  if (HORS_PRODUIT.test(bas)) return false;
  return /[a-z]{3,}/.test(bas) && /\d/.test(bas);
}

const UNITE = /^(?:mg|g|ml|mcg|µg|ui|%|l|kg)$/i;

/**
 * Le nom du produit, et ou il s'arrete : ce qui precede la premiere colonne de
 * chiffres. Un nombre suivi d'une unite (« 500 mg ») ou colle a elle
 * (« 500mg ») fait partie du nom ; un nombre seul, apres des lettres, ouvre
 * les colonnes.
 */
function lireLibelle(ligne: string): { libelle: string; fin: number } {
  const mots = [...ligne.matchAll(/\S+/g)];
  const garde: string[] = [];
  let fin = 0;
  for (let k = 0; k < mots.length; k++) {
    const brut = mots[k]![0];
    const m = brut.replace(/[|;:]+$/, '');
    if (m === '' || m === '|') continue;
    const nombrePur = /^\d+(?:[.,]\d+)*$/.test(m);
    if (nombrePur && garde.some((g) => /[a-z]/i.test(g))) {
      const suivant = mots[k + 1]?.[0] ?? '';
      if (!UNITE.test(suivant)) break;
      garde.push(m, suivant);
      fin = mots[k + 1]!.index! + suivant.length;
      k++;
      continue;
    }
    garde.push(m);
    fin = mots[k]!.index! + brut.length;
  }
  const libelle = garde.join(' ').replace(/^[\d.\-)\s]+(?=[a-z])/i, '').trim();
  return { libelle, fin };
}

/**
 * Les traits d'un tableau photographie sont lus comme des caracteres (« | »,
 * « [ », « — ») ; une virgule se colle aux nombres (« 100, »). On les retire
 * avant de lire la ligne.
 */
export function nettoyerLigne(ligne: string): string {
  return ligne
    .replace(/[|[\]{}—–_]+/g, ' ')
    .replace(/(\d)[,;:.](?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function analyserLigne(brute: string): LigneLue | null {
  const ligne = nettoyerLigne(brute);
  if (!estLigneProduit(ligne)) return null;
  const peremption = lirePeremption(ligne);
  let sansDate = peremption ? ligne.replace(peremption.brut, ' ') : ligne;
  const lot = lireLot(sansDate);
  if (lot) sansDate = sansDate.replace(lot.brut, ' ');
  const { libelle, fin } = lireLibelle(sansDate);
  if (libelle.replace(/[^a-z]/gi, '').length < 3) return null;
  // Les colonnes viennent apres le nom : le « 500 » de « 500 mg » n'est pas
  // une quantite.
  const colonnes = lireColonnes(groupesDeChiffres(sansDate.slice(fin)));
  return {
    libelle,
    quantite: colonnes.quantite,
    numeroLot: lot?.lot ?? null,
    datePeremption: peremption?.date ?? null,
    prixAchatGnf: colonnes.prix,
    montantVerifie: colonnes.verifie,
    quantiteDeduite: colonnes.deduite,
  };
}

/** Le numero de la facture : un code qui suit « Facture n° », et qui porte un chiffre. */
export function lireNumeroFacture(texte: string): string | null {
  const re = /\b(?:facture|invoice|fact\.?)\s*(?:n[°ºo]\.?|no\.?|num(?:[ée]ro)?\.?|#)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{2,30})/gi;
  for (let m = re.exec(texte); m; m = re.exec(texte)) {
    if (/\d/.test(m[1]!)) return m[1]!.toUpperCase();
  }
  return null;
}

/** La date de la facture : celle d'une ligne qui dit « date », sinon la premiere du document. */
export function lireDateFacture(lignes: string[]): string | null {
  for (const l of lignes) {
    if (/\bdate\b/i.test(normaliser(l)) && !/peremp|expir/i.test(normaliser(l))) {
      const d = lireDate(l);
      if (d) return d;
    }
  }
  for (const l of lignes) {
    if (estLigneProduit(l)) continue;
    const d = lireDate(l);
    if (d) return d;
  }
  return null;
}

/**
 * Le fournisseur : d'abord un fournisseur deja connu de cette pharmacie dont
 * le nom figure sur la facture ; sinon la premiere ligne de l'en-tete qui
 * ressemble a un nom.
 */
export function lireFournisseur(lignes: string[], connus: string[]): string | null {
  const texte = normaliser(lignes.join(' '));
  const trouve = [...connus]
    .sort((a, b) => b.length - a.length)
    .find((f) => f.trim().length >= 3 && texte.includes(normaliser(f.trim())));
  if (trouve) return trouve.trim();
  for (const l of lignes.slice(0, 6)) {
    const propre = l.replace(/[|_*=]+/g, ' ').replace(/\s+/g, ' ').trim();
    const bas = normaliser(propre);
    const lettres = bas.replace(/[^a-z]/g, '').length;
    if (lettres < 3 || propre.length > 80) continue;
    if (/\b(facture|invoice|date|tel|rccm|nif|bp|client|adresse)\b/.test(bas)) continue;
    if (lettres < propre.replace(/\s/g, '').length / 2) continue;
    return propre;
  }
  return null;
}

export function analyserTexteFacture(texte: string, fournisseursConnus: string[] = []): FactureLue {
  const lignes = texte
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
  return {
    fournisseur: lireFournisseur(lignes, fournisseursConnus),
    numeroFacture: lireNumeroFacture(texte),
    dateFacture: lireDateFacture(lignes),
    lignes: lignes.map(analyserLigne).filter((l): l is LigneLue => l !== null),
  };
}

/**
 * Ce que vaut une lecture : une ligne dont le montant tombe juste compte
 * plus qu'une ligne a la quantite deduite, qui compte plus qu'une ligne
 * incomplete. L'en-tete departage les egalites.
 */
export function valeurLecture(f: FactureLue): number {
  const lignes = f.lignes.reduce(
    (t, l) => t + (l.montantVerifie ? 3 : l.quantiteDeduite ? 2 : l.quantite !== null && l.prixAchatGnf !== null ? 1 : 0),
    0,
  );
  const entete = [f.fournisseur, f.numeroFacture, f.dateFacture].filter((x) => x !== null).length;
  return lignes * 10 + entete;
}

/**
 * La meilleure de plusieurs lectures d'une meme facture (une par passe de
 * lecture). L'en-tete manquant de la meilleure est complete par les autres :
 * une passe lit mieux le tableau, une autre la date.
 */
export function meilleureLecture(textes: string[], fournisseursConnus: string[] = []): FactureLue {
  const lectures = textes.map((t) => analyserTexteFacture(t, fournisseursConnus));
  if (lectures.length === 0) return analyserTexteFacture('', fournisseursConnus);
  const [meilleure, ...autres] = [...lectures].sort((a, b) => valeurLecture(b) - valeurLecture(a));
  return {
    ...meilleure!,
    fournisseur: meilleure!.fournisseur ?? autres.find((a) => a.fournisseur)?.fournisseur ?? null,
    numeroFacture: meilleure!.numeroFacture ?? autres.find((a) => a.numeroFacture)?.numeroFacture ?? null,
    dateFacture: meilleure!.dateFacture ?? autres.find((a) => a.dateFacture)?.dateFacture ?? null,
  };
}
