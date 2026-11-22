// shared/utils/tableur.ts
//
// Lire un tableur (Excel .xlsx ou CSV) dans le navigateur, en lignes de
// texte. Sert a l'import du registre des medicaments.
//
// Un .xlsx n'est qu'une archive zip de fichiers XML : `fflate` l'ouvre, et
// l'analyseur XML du navigateur lit la premiere feuille. Pas de bibliotheque
// Excel complete : celles qui existent tirent des dependances trop recentes,
// ou portent des failles connues (decision du 2026-11-22).
import { unzipSync, strFromU8 } from 'fflate';

/** Une ligne du tableur : une case par colonne, en texte, vide si absente. */
export type LigneTableur = string[];

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

/** « B12 » -> 1 (colonne B, a partir de zero). */
export function indexDeColonne(reference: string): number {
  const lettres = /^([A-Z]+)/.exec(reference.toUpperCase())?.[1] ?? 'A';
  let n = 0;
  for (const l of lettres) n = n * 26 + (l.charCodeAt(0) - 64);
  return n - 1;
}

function xml(texte: string): Document {
  return new DOMParser().parseFromString(texte, 'application/xml');
}

function enfants(parent: Element | Document, nom: string): Element[] {
  return Array.from(parent.getElementsByTagNameNS(NS_MAIN, nom));
}

/** Le texte d'un `<si>` ou d'un `<is>` : tous ses `<t>`, mis bout a bout. */
function texteRiche(el: Element): string {
  return enfants(el, 't').map((t) => t.textContent ?? '').join('');
}

/** Le chemin de la premiere feuille, d'apres le classeur et ses relations. */
function cheminPremiereFeuille(fichiers: Record<string, Uint8Array>): string {
  const classeur = fichiers['xl/workbook.xml'];
  const relations = fichiers['xl/_rels/workbook.xml.rels'];
  if (classeur && relations) {
    const feuille = enfants(xml(strFromU8(classeur)), 'sheet')[0];
    const id = feuille?.getAttribute('r:id') ?? feuille?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const rel = Array.from(xml(strFromU8(relations)).getElementsByTagName('Relationship')).find((r) => r.getAttribute('Id') === id);
    const cible = rel?.getAttribute('Target');
    if (cible) {
      const chemin = cible.startsWith('/') ? cible.slice(1) : `xl/${cible}`;
      if (fichiers[chemin]) return chemin;
    }
  }
  const repli = Object.keys(fichiers).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort()[0];
  if (!repli) throw new Error('Aucune feuille dans ce classeur');
  return repli;
}

/** La premiere feuille d'un .xlsx, ligne par ligne, lignes vides comprises. */
export function lireXlsx(contenu: Uint8Array): LigneTableur[] {
  let fichiers: Record<string, Uint8Array>;
  try {
    fichiers = unzipSync(contenu);
  } catch {
    throw new Error("Ce fichier n'est pas un classeur Excel (.xlsx) lisible");
  }
  const partages = fichiers['xl/sharedStrings.xml']
    ? enfants(xml(strFromU8(fichiers['xl/sharedStrings.xml'])), 'si').map(texteRiche)
    : [];
  const feuille = xml(strFromU8(fichiers[cheminPremiereFeuille(fichiers)]!));

  const lignes: LigneTableur[] = [];
  for (const row of enfants(feuille, 'row')) {
    // Le numero de ligne d'Excel : on garde les trous, pour que le rapport
    // designe la bonne ligne du tableur.
    const numero = Number(row.getAttribute('r') ?? lignes.length + 1);
    while (lignes.length < numero - 1) lignes.push([]);
    const cases: string[] = [];
    enfants(row, 'c').forEach((c, rang) => {
      const ref = c.getAttribute('r');
      const col = ref ? indexDeColonne(ref) : rang;
      const type = c.getAttribute('t');
      const v = enfants(c, 'v')[0]?.textContent ?? '';
      let valeur: string;
      if (type === 's') valeur = partages[Number(v)] ?? '';
      else if (type === 'inlineStr') valeur = texteRiche(c);
      else if (type === 'b') valeur = v === '1' ? 'oui' : 'non';
      else valeur = v;
      while (cases.length < col) cases.push('');
      cases[col] = valeur;
    });
    lignes.push(cases);
  }
  return lignes;
}

/**
 * Un CSV, en tenant compte des guillemets et du separateur (point-virgule
 * d'Excel en francais, ou virgule). Le BOM d'Excel est retire.
 */
export function lireCsv(texte: string): LigneTableur[] {
  const t = texte.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  // Le separateur se deduit des premieres lignes, pas de la premiere seule :
  // un registre commence souvent par un titre sans aucun separateur, et tout
  // le fichier se lisait alors comme une seule colonne (trouve par un test le
  // 2026-11-22). A egalite, le point-virgule d'Excel en francais gagne.
  const debut = t.split('\n').filter((l) => l.trim() !== '').slice(0, 20).join('\n');
  const pointsVirgules = (debut.match(/;/g) ?? []).length;
  const sep = pointsVirgules > 0 && pointsVirgules >= (debut.match(/,/g) ?? []).length ? ';' : ',';
  const lignes: LigneTableur[] = [];
  let ligne: string[] = [];
  let champ = '';
  let guillemets = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (guillemets) {
      if (ch === '"' && t[i + 1] === '"') { champ += '"'; i++; }
      else if (ch === '"') guillemets = false;
      else champ += ch;
    } else if (ch === '"') guillemets = true;
    else if (ch === sep) { ligne.push(champ); champ = ''; }
    else if (ch === '\n') { ligne.push(champ); lignes.push(ligne); ligne = []; champ = ''; }
    else champ += ch;
  }
  if (champ !== '' || ligne.length > 0) { ligne.push(champ); lignes.push(ligne); }
  return lignes;
}

/** Le contenu du fichier ; `FileReader` quand `arrayBuffer()` manque (anciens navigateurs). */
function lireOctets(fichier: File): Promise<ArrayBuffer> {
  if (typeof fichier.arrayBuffer === 'function') return fichier.arrayBuffer();
  return new Promise((resoudre, rejeter) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resoudre(lecteur.result as ArrayBuffer);
    lecteur.onerror = () => rejeter(lecteur.error ?? new Error('Lecture du fichier impossible'));
    lecteur.readAsArrayBuffer(fichier);
  });
}

/** Lit le fichier choisi, Excel ou CSV, d'apres son contenu. */
export async function lireTableur(fichier: File): Promise<LigneTableur[]> {
  const octets = new Uint8Array(await lireOctets(fichier));
  // Un .xlsx commence par la signature d'un zip : « PK ».
  if (octets[0] === 0x50 && octets[1] === 0x4b) return lireXlsx(octets);
  return lireCsv(new TextDecoder('utf-8').decode(octets));
}

// ── Les colonnes du registre ─────────────────────────────────────────

/** Les champs du catalogue que l'import connait, dans l'ordre de l'ecran. */
export const CHAMPS_CATALOGUE = [
  'libelle', 'numeroAmm', 'dci', 'forme', 'dosage', 'nomCommercial', 'categorie',
  'classeTherapeutique', 'codeAtc', 'prixUnitaireGnf', 'listeEssentielle', 'estReglemente', 'contreIndications',
] as const;
export type ChampCatalogue = (typeof CHAMPS_CATALOGUE)[number];

const sansAccents = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Les intitules qu'un registre peut porter pour chaque champ. Un registre
 * officiel n'a pas nos noms de colonnes : on les devine, et l'operateur
 * corrige ce qui a ete mal devine.
 */
const SYNONYMES: Record<ChampCatalogue, string[]> = {
  libelle: ['libelle', 'designation', 'denomination', 'nom du produit', 'produit', 'nom', 'specialite', 'nom de la specialite'],
  numeroAmm: ['numero amm', 'n amm', 'no amm', 'amm', 'numero d amm', 'n d amm', 'num amm', 'numero autorisation', 'numero d autorisation'],
  dci: ['dci', 'denomination commune', 'principe actif', 'molecule', 'substance active'],
  forme: ['forme', 'forme galenique', 'forme pharmaceutique'],
  dosage: ['dosage', 'concentration', 'teneur'],
  nomCommercial: ['nom commercial', 'marque', 'nom de marque'],
  categorie: ['categorie', 'type de produit'],
  classeTherapeutique: ['classe therapeutique', 'classe', 'famille therapeutique'],
  codeAtc: ['code atc', 'atc'],
  prixUnitaireGnf: ['prix', 'prix unitaire', 'prix public', 'prix de reference', 'prix gnf', 'prix unitaire gnf'],
  listeEssentielle: ['liste essentielle', 'essentiel', 'lnme', 'medicament essentiel'],
  estReglemente: ['reglemente', 'sur ordonnance', 'prescription obligatoire'],
  contreIndications: ['contre indications', 'contre indication'],
};

/** La colonne du fichier qui correspond le mieux a chaque champ, ou -1. */
export function devinerCorrespondance(entetes: string[]): Record<ChampCatalogue, number> {
  const normes = entetes.map(sansAccents);
  const pris = new Set<number>();
  const resultat = {} as Record<ChampCatalogue, number>;
  for (const champ of CHAMPS_CATALOGUE) {
    const candidats = [sansAccents(champ.replace(/([A-Z])/g, ' $1')), ...SYNONYMES[champ]];
    let trouve = -1;
    for (const c of candidats) {
      trouve = normes.findIndex((e, i) => !pris.has(i) && e === c);
      if (trouve >= 0) break;
    }
    if (trouve >= 0) pris.add(trouve);
    resultat[champ] = trouve;
  }
  return resultat;
}

/** La ligne d'en-tete : la premiere qui nomme au moins deux champs connus. */
export function trouverEntete(lignes: LigneTableur[]): number {
  for (let i = 0; i < Math.min(lignes.length, 30); i++) {
    const corr = devinerCorrespondance(lignes[i]!);
    if (Object.values(corr).filter((v) => v >= 0).length >= 2) return i;
  }
  return lignes.findIndex((l) => l.some((c) => c.trim() !== ''));
}

/**
 * Le CSV que l'API attend, construit d'apres la correspondance choisie.
 *
 * Une ligne physique par ligne du tableur, et autant de lignes vides avant
 * l'en-tete qu'il y en a dans le fichier : les numeros du rapport sont ceux
 * du tableur de l'operateur.
 */
export function versCsvCatalogue(lignes: LigneTableur[], indexEntete: number, corr: Record<ChampCatalogue, number>): string {
  const champs = CHAMPS_CATALOGUE.filter((c) => corr[c] >= 0);
  const cellule = (v: string) => {
    const propre = v.replace(/[\r\n]+/g, ' ').trim();
    return /[;"]/.test(propre) ? `"${propre.replace(/"/g, '""')}"` : propre;
  };
  const sortie: string[] = [];
  for (let i = 0; i < indexEntete; i++) sortie.push('');
  sortie.push(champs.join(';'));
  for (const ligne of lignes.slice(indexEntete + 1)) {
    sortie.push(champs.map((c) => cellule(ligne[corr[c]] ?? '')).join(';'));
  }
  return sortie.join('\n');
}
