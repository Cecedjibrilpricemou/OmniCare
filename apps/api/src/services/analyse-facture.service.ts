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
  /\b(total|sous[- ]?total|montant|tva|net a payer|a payer|remise|acompte|page|tel|telephone|fax|rccm|nif|adresse|email|e-mail|site|banque|compte|iban|facture|date|client|designation|libelle|qte|quantite|prix unitaire|merci|signature|cachet|conakry|guinee|bp|bon de commande|bon de livraison|livraison|echeance|delai|reglement|virement|orange money|pharmacien|grossiste|agrement|frais|transport|reclamations?|penalites?|coordonnees)\b/;

/**
 * La ligne des titres du tableau (« Code Designation Lot Peremption Qte Prix
 * Montant »). Lue sur une photo, elle sort souvent abimee (« Destoinaition »,
 * « PrixBunit ») : trois titres reconnus suffisent, et aucun montant - une
 * ligne de produit, elle, en porte toujours.
 */
const TITRES_COLONNES = ['code', 'design', 'libelle', 'produit', 'article', 'lot', 'perem', 'expir', 'qte', 'quant', 'prix', 'montant'];
export function estEnTeteTableau(ligne: string): boolean {
  const bas = normaliser(ligne);
  if (/\d{3}/.test(bas)) return false;
  return TITRES_COLONNES.filter((t) => bas.includes(t)).length >= 3;
}

/** La fin du tableau : les totaux, la remise, le net. */
const FIN_TABLEAU = /^\W*(total|sous[- ]?total|remise|net\b|montant total|tva|frais)/;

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

/** Un mot qui ressemble a un code : lettres et chiffres meles, sans espace. */
function estCode(mot: string): boolean {
  const m = mot.replace(/[,;:|]+$/, '');
  if (m.length < 4 || m.length > 15) return false;
  if (DOSAGE.test(m) || CONDITIONNEMENT.test(m)) return false;
  return /[a-z]/i.test(m) && /\d/.test(m) && /^[A-Z0-9\-]+$/i.test(m) && /[A-Z]/.test(m);
}

/**
 * Un numero de lot : apres « lot », sinon un code. **Quand une ligne en porte
 * plusieurs, le lot est celui qui precede la peremption** : une facture met le
 * code de l'article en tete (« AMX500 Amoxicilline ... A1234 03/2028 »), et le
 * prendre pour le lot faisait entrer en stock un lot qui n'existe pas
 * (constate le 2026-12-02). Sans peremption, le dernier code de la ligne.
 */
function lireLot(ligne: string, finAvantPeremption: number | null): { lot: string; brut: string; index: number } | null {
  const apres = /\blot\s*(?:n[°o]\.?)?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/]{2,19})/i.exec(ligne);
  if (apres) return { lot: apres[1]!.toUpperCase(), brut: apres[0], index: apres.index };
  const codes = [...ligne.matchAll(/\S+/g)].filter((m) => estCode(m[0])).map((m) => ({ brut: m[0], index: m.index! }));
  if (codes.length === 0) return null;
  const avant = finAvantPeremption === null ? [] : codes.filter((c) => c.index < finAvantPeremption);
  // Le code en tete de ligne est celui de l'article, pas le lot, des qu'il y en a un autre.
  const candidats = codes.length > 1 ? codes.filter((c) => c.index > 0) : codes;
  const choisi = avant.filter((c) => candidats.includes(c)).at(-1) ?? candidats.at(-1)!;
  return { lot: choisi.brut.replace(/[,;:|]+$/, '').toUpperCase(), brut: choisi.brut, index: choisi.index };
}

/**
 * Le filigrane d'une facture d'exemple, ou une impression pale, fait lire les
 * zeros comme des lettres : « 3U », « 12 UUU », « 36U VUV » pour 30, 12 000 et
 * 360 000 (constate le 2026-12-02). Dans un nombre qui commence par un
 * chiffre, U et O sont des zeros ; trois U, O ou V apres un nombre sont ses
 * milliers.
 */
export function corrigerZeros(ligne: string): string {
  const mots = ligne.split(' ');
  return mots
    .map((mot, i) => {
      if (/^\d[\dUuOo]*[,;:.]?$/.test(mot)) return mot.replace(/[UuOo]/g, '0');
      if (/^[UuOoVv0]{3}[,;:.]?$/.test(mot) && i > 0 && /^\d[\dUuOo]*$/.test(mots[i - 1]!)) return mot.replace(/[UuOoVv]/g, '0');
      return mot;
    })
    .join(' ');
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

/** Les contenants : le nombre qui les suit est un conditionnement, pas une quantite. */
const CONTENANTS = new Set(['boite', 'boites', 'bte', 'bt', 'b', 'flacon', 'flacons', 'fl', 'sachet', 'sachets', 'tube', 'tubes',
  'plaquette', 'plaquettes', 'blister', 'blisters', 'ampoule', 'ampoules', 'carton', 'cartons', 'paquet', 'paquets', 'pot', 'pots']);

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
    const nombrePur = /^\d+(?:[.,]\d+)*[,;]?$/.test(m);
    if (nombrePur && garde.some((g) => /[a-z]/i.test(g))) {
      // « boite de 12 » : le conditionnement fait partie du nom. Seulement avec
      // « de » : dans « B/12 20 » ou « sachet 100 », le nombre est la quantite.
      const avant = normaliser(garde.at(-1) ?? '');
      const avant2 = normaliser(garde.at(-2) ?? '').replace(/[,;:.]+$/, '');
      if (avant === 'de' && CONTENANTS.has(avant2)) {
        garde.push(m);
        fin = mots[k]!.index! + brut.length;
        continue;
      }
      // « 500 mg, » : la virgule apres l'unite ne la cache pas.
      const suivant = mots[k + 1]?.[0] ?? '';
      if (!UNITE.test(suivant.replace(/[,;:.]+$/, ''))) break;
      garde.push(m, suivant);
      fin = mots[k + 1]!.index! + suivant.length;
      k++;
      continue;
    }
    garde.push(m);
    fin = mots[k]!.index! + brut.length;
  }
  const libelle = garde.join(' ').replace(/^[\d.\-)\s]+(?=[a-z])/i, '').replace(/[\s,;:\-=]+$/, '').trim();
  return { libelle, fin };
}

/**
 * Les traits d'un tableau photographie sont lus comme des caracteres (« | »,
 * « [ », « — ») ; une virgule se colle aux nombres (« 100, »). On les retire
 * avant de lire la ligne.
 */
export function nettoyerLigne(ligne: string): string {
  return ligne
    .replace(/[|[\]{}—–_=«»]+/g, ' ')
    .replace(/(\d)[,;:.](?=\s|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface OptionsLigne {
  /** Le tableau commence par une colonne « Code » : le premier mot de la ligne est ce code. */
  avecCode?: boolean;
}

export function analyserLigne(brute: string, options: OptionsLigne = {}): LigneLue | null {
  let ligne = corrigerZeros(nettoyerLigne(brute));
  if (!estLigneProduit(ligne)) return null;
  // La colonne « Code » : le code de l'article chez le fournisseur, ni le nom ni le lot.
  if (options.avecCode) ligne = ligne.replace(/^\S+\s+/, '');
  const peremption = lirePeremption(ligne);
  const indexPeremption = peremption ? ligne.indexOf(peremption.brut) : null;
  const lot = lireLot(ligne, indexPeremption);
  let sansDate = ligne;
  if (lot) sansDate = sansDate.slice(0, lot.index) + ' '.repeat(lot.brut.length) + sansDate.slice(lot.index + lot.brut.length);
  if (peremption) sansDate = sansDate.replace(peremption.brut, ' ');
  // Sans colonne « Code » annoncee : un code en tete de ligne, qui n'est pas le lot, est celui de l'article.
  if (!options.avecCode && (!lot || lot.index > 0)) {
    const tete = /^(\S+)\s+/.exec(sansDate);
    if (tete && estCode(tete[1]!)) sansDate = sansDate.slice(tete[0].length);
  }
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
    // « Date de facture : 01/12/2026 » : une date n'est pas un numero.
    if (/\d/.test(m[1]!) && !lireDate(m[1]!)) return m[1]!.toUpperCase();
  }
  // « FACTURE » d'un cote du bandeau, « N° FF-2026-004871 » de l'autre : un
  // « N° » suivi d'un code, hors compte client, agrement et identifiants fiscaux.
  for (const ligne of texte.split(/\r?\n/)) {
    if (/compte|client|agr[ée]ment|nif|rccm|t[ée]l/i.test(ligne)) continue;
    const n = /\bn[°º]\s*[:\-]?\s*([A-Z]{1,5}[-/]?\d[A-Z0-9\-/]{3,25})/i.exec(ligne);
    if (n && !lireDate(n[1]!)) return n[1]!.toUpperCase();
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
    // Le filigrane (« EXEMPLE », « COPIE ») vient souvent en tete du texte d'un PDF.
    if (/^(exemple|copie|duplicata|specimen|original|brouillon|annule)$/.test(bas)) continue;
    if (lettres < propre.replace(/\s/g, '').length / 2) continue;
    // Un vrai nom a surtout des mots : « - E PS LL — - LS », lu dans un bandeau
    // sombre, n'en a aucun (constate le 2026-12-02). Mieux vaut un champ vide.
    const mots = propre.split(' ').filter((m) => /\w/.test(m));
    if (mots.filter((m) => /[a-zà-ÿ]{3,}/i.test(m)).length * 2 < mots.length) continue;
    // Ni une suite de signes parasites (« IR ; Min Æ PtA) fl (æ @ »).
    if ((propre.match(/[^a-zà-ÿ0-9 .,'&-]/gi) ?? []).length > 2) continue;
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
    lignes: lignesDuTableau(lignes),
  };
}

/**
 * Les produits : **les lignes du tableau seulement**, entre la ligne des
 * titres et les totaux, quand on la trouve. Autrement, toute ligne qui porte
 * un nom et des nombres passait pour un produit : le bloc « Dr Exemple,
 * pharmacien - Bon de commande - Delai : 30 jours » entrait en stock avec 30
 * unites (constate le 2026-12-02). Sans ligne de titres, on lit tout, comme
 * avant.
 */
function lignesDuTableau(lignes: string[]): LigneLue[] {
  const iTitres = lignes.findIndex(estEnTeteTableau);
  let zone = lignes;
  let avecCode = false;
  if (iTitres >= 0) {
    const fin = lignes.findIndex((l, i) => i > iTitres && FIN_TABLEAU.test(normaliser(l)));
    zone = lignes.slice(iTitres + 1, fin < 0 ? undefined : fin);
    avecCode = /^\W*code\b/.test(normaliser(lignes[iTitres]!));
  }
  return zone.map((l) => analyserLigne(l, { avecCode })).filter((l): l is LigneLue => l !== null);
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
