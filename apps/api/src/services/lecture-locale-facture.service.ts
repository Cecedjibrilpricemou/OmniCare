// src/services/lecture-locale-facture.service.ts
//
// La lecture gratuite d'une facture, sur le serveur, sans rien envoyer
// ailleurs (decision du 2026-11-21) : le texte, ligne par ligne.
//
//   - une **photo** (JPEG, PNG, WebP) est redressee, agrandie et mise en
//     niveaux de gris par sharp, puis lue par Tesseract en francais ; les
//     donnees de la langue sont installees avec le paquet
//     `@tesseract.js-data/fra`, rien n'est telecharge a l'execution ;
//   - un **PDF** produit par un logiciel porte deja son texte : pdfjs le rend
//     tel quel, colonnes remises sur leur ligne. Un PDF qui n'est qu'une image
//     scannee est dessine page par page, puis lu comme une photo.
//
// Ce fichier ne comprend rien a la facture : `analyse-facture.service.ts` le
// fait. Il est remplace en test.
import sharp from 'sharp';
import { createWorker, PSM, type Worker } from 'tesseract.js';

import { logger } from '../config/logger';
import { LECTURE_IMAGE } from '../utils/image-limites';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const DONNEES_FRA = require('@tesseract.js-data/fra') as { langPath: string; gzip: boolean };

/**
 * La largeur a laquelle l'image est lue. Mesure le 2026-11-21 sur une facture
 * fictive : 2700 points lisent mieux qu'une image plus petite, surtout une
 * photo floue.
 */
const LARGEUR_LECTURE = 2700;
/** Une facture tient sur peu de pages ; au-dela, on ne lit pas tout. */
export const PAGES_MAX = 4;
/** Moins de texte que cela dans un PDF : c'est une image scannee. */
const TEXTE_MIN_PDF = 40;

/**
 * Les deux facons de lire, mesurees le 2026-11-21 sur une facture fictive :
 *
 *   - une image nette se lit le mieux en niveaux de gris, la page decoupee
 *     automatiquement (10 reperes sur 10) ;
 *   - une photo floue ou penchee se lit le mieux en noir et blanc franc, comme
 *     un seul bloc (6 sur 10, contre 0 a 1 autrement).
 *
 * On lit donc les deux fois, et l'appelant garde la lecture qui donne la
 * facture la plus coherente.
 */
const PASSES = [
  { seuil: 0, mode: PSM.AUTO },
  { seuil: 160, mode: PSM.SINGLE_BLOCK },
] as const;

let worker: Promise<Worker> | null = null;

/** Un seul lecteur pour tout le serveur : le charger coute plus que lire. */
function lecteur(): Promise<Worker> {
  if (!worker) {
    worker = createWorker('fra', 1, { langPath: DONNEES_FRA.langPath, gzip: DONNEES_FRA.gzip, cacheMethod: 'none' }).catch(
      (e: unknown) => {
        worker = null;
        throw e;
      },
    );
  }
  return worker;
}

/** Plus long que cela, un trait sombre n'est pas une lettre : c'est un bord de tableau. */
const TRAIT_MIN = 90;
const SOMBRE = 140;

/**
 * Efface les traits d'un tableau, en place, sur une image en niveaux de gris.
 *
 * Tesseract lit mal le texte colle aux bords des cases : sur une facture
 * fictive, les lignes du tableau tombaient a « Paracéama s0omgepame (mm » alors
 * que l'en-tete, hors tableau, etait parfait (constate le 2026-11-21). Une
 * lettre ne fait jamais un trait de 90 points a cette taille de lecture ; un
 * bord de case, si.
 */
export function effacerTraits(px: Uint8Array, largeur: number, hauteur: number): void {
  const blanchir: number[] = [];
  for (let y = 0; y < hauteur; y++) {
    let debut = -1;
    for (let x = 0; x <= largeur; x++) {
      const sombre = x < largeur && px[y * largeur + x]! < SOMBRE;
      if (sombre && debut < 0) debut = x;
      if (!sombre && debut >= 0) {
        if (x - debut >= TRAIT_MIN) for (let k = debut; k < x; k++) blanchir.push(y * largeur + k);
        debut = -1;
      }
    }
  }
  for (let x = 0; x < largeur; x++) {
    let debut = -1;
    for (let y = 0; y <= hauteur; y++) {
      const sombre = y < hauteur && px[y * largeur + x]! < SOMBRE;
      if (sombre && debut < 0) debut = y;
      if (!sombre && debut >= 0) {
        if (y - debut >= TRAIT_MIN) for (let k = debut; k < y; k++) blanchir.push(k * largeur + x);
        debut = -1;
      }
    }
  }
  for (const i of blanchir) px[i] = 255;
}

export async function preparerImage(image: Buffer, seuil: number): Promise<Buffer> {
  // Le fond blanc d'abord : une page de PDF dessinee, ou un PNG, peut etre
  // transparente, et le gris d'une transparence est du noir.
  let img = sharp(image, { ...LECTURE_IMAGE, failOn: 'error' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: LARGEUR_LECTURE })
    .grayscale()
    .normalize();
  if (seuil > 0) img = img.threshold(seuil);
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const px = new Uint8Array(data.buffer, data.byteOffset, data.length);
  effacerTraits(px, info.width, info.height);
  return sharp(Buffer.from(px), { raw: { width: info.width, height: info.height, channels: 1 } }).png().toBuffer();
}

/** Le texte d'une image, une fois par passe. */
export async function lireImage(image: Buffer): Promise<string[]> {
  const w = await lecteur();
  const textes: string[] = [];
  for (const passe of PASSES) {
    // Une facture est un tableau : on garde les espaces entre les colonnes.
    await w.setParameters({ tessedit_pageseg_mode: passe.mode, preserve_interword_spaces: '1' });
    const { data } = await w.recognize(await preparerImage(image, passe.seuil));
    textes.push(data.text);
  }
  return textes;
}

// pdfjs n'existe qu'en module ES ; le serveur est en CommonJS, ou TypeScript
// change `import()` en `require()`. Cette fonction garde le vrai `import()`.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const importer = new Function('m', 'return import(m)') as (m: string) => Promise<unknown>;

type ElementTexte = { str: string; transform: number[] };
type PagePdf = {
  getTextContent: () => Promise<{ items: unknown[] }>;
  getViewport: (o: { scale: number }) => { width: number; height: number };
  render: (o: Record<string, unknown>) => { promise: Promise<void> };
};
type DocumentPdf = {
  numPages: number;
  getPage: (n: number) => Promise<PagePdf>;
  canvasFactory: { create: (l: number, h: number) => { canvas: { toBuffer: (t: string) => Buffer }; context: unknown } };
};

/**
 * Le texte d'une page, une ligne par rangee : pdfjs rend des morceaux places,
 * pas des lignes. On regroupe ceux qui sont a la meme hauteur, de gauche a
 * droite.
 */
export function rangerEnLignes(elements: ElementTexte[]): string {
  const rangees: { y: number; morceaux: { x: number; str: string }[] }[] = [];
  for (const e of elements) {
    if (!e.str?.trim()) continue;
    const x = e.transform[4] ?? 0;
    const y = e.transform[5] ?? 0;
    const rangee = rangees.find((r) => Math.abs(r.y - y) <= 3);
    if (rangee) rangee.morceaux.push({ x, str: e.str });
    else rangees.push({ y, morceaux: [{ x, str: e.str }] });
  }
  return rangees
    .sort((a, b) => b.y - a.y)
    .map((r) => r.morceaux.sort((a, b) => a.x - b.x).map((m) => m.str.trim()).join(' '))
    .join('\n');
}

/**
 * Le texte d'un PDF. Un PDF produit par un logiciel rend un seul texte ; un PDF
 * scanne rend un texte par passe de lecture, pages mises bout a bout.
 */
export async function lirePdf(pdf: Buffer): Promise<{ textes: string[]; scanne: boolean }> {
  const pdfjs = (await importer('pdfjs-dist/legacy/build/pdf.mjs')) as {
    getDocument: (o: Record<string, unknown>) => { promise: Promise<DocumentPdf>; destroy: () => Promise<void> };
  };
  const tache = pdfjs.getDocument({ data: new Uint8Array(pdf), isEvalSupported: false, useSystemFonts: true });
  try {
    const doc = await tache.promise;
    const pages = Math.min(doc.numPages, PAGES_MAX);
    const textes: string[] = [];
    for (let n = 1; n <= pages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      textes.push(rangerEnLignes(items as ElementTexte[]));
    }
    const texte = textes.join('\n');
    if (texte.replace(/\s/g, '').length >= TEXTE_MIN_PDF) return { textes: [texte], scanne: false };

    // Une image scannee dans un PDF : on dessine chaque page, puis on la lit.
    const parPasse: string[][] = PASSES.map(() => []);
    for (let n = 1; n <= pages; n++) {
      const page = await doc.getPage(n);
      const vue = page.getViewport({ scale: 2 });
      const { canvas, context } = doc.canvasFactory.create(Math.ceil(vue.width), Math.ceil(vue.height));
      await page.render({ canvasContext: context, canvas, viewport: vue }).promise;
      const lus = await lireImage(canvas.toBuffer('image/png'));
      lus.forEach((t, k) => parPasse[k]!.push(t));
    }
    return { textes: parPasse.map((p) => p.join('\n')), scanne: true };
  } finally {
    await tache.destroy().catch((e: unknown) => logger.warn('[FACTURE] fermeture du PDF', { erreur: String(e) }));
  }
}
