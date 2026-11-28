// Lire le code-barres d'une boite avec la camera (2026-11-28).
//
// Deux moteurs, choisis a l'ouverture :
//   - le lecteur integre au navigateur (`BarcodeDetector`), la ou il existe :
//     Chrome sur Android, le telephone du comptoir. Rapide, rien a charger ;
//   - sinon zxing (`@zxing/library`), charge a la demande : la webcam d'un PC
//     sous Windows, ou le navigateur n'a pas de lecteur integre. Le fichier
//     n'est telecharge que la premiere fois qu'on ouvre la camera en mode
//     code-barres ; le reste du site ne le paie pas.
//
// Les formats sont ceux des boites : EAN-13 et EAN-8 (medicaments, laits,
// parapharmacie), UPC (produits importes d'Amerique), Code 128, Code 39 et
// ITF (cartons, etiquettes de grossistes).

/** Ce que la camera donne a chaque image : le code lu, ou rien. */
export type LecteurCodeBarres = (video: HTMLVideoElement, canvas: HTMLCanvasElement) => Promise<string | null>;

export const FORMATS_NATIFS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'] as const;

/**
 * Au-dela, zxing travaille sur une image reduite : une image HD entiere a
 * chaque passage ferait chauffer un PC modeste, sans lire mieux un code qui
 * occupe le centre de l'image.
 */
export const LARGEUR_MAX = 960;

interface DetecteurNatif {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue?: string }>>;
}
interface ConstructeurDetecteur {
  new (options: { formats: string[] }): DetecteurNatif;
  getSupportedFormats(): Promise<string[]>;
}

/** Le lecteur integre au navigateur, s'il existe et connait nos formats. */
export async function lecteurNatif(
  global: { BarcodeDetector?: ConstructeurDetecteur } = globalThis as { BarcodeDetector?: ConstructeurDetecteur },
): Promise<LecteurCodeBarres | null> {
  const Detecteur = global.BarcodeDetector;
  if (!Detecteur) return null;
  try {
    const disponibles = await Detecteur.getSupportedFormats();
    const formats = FORMATS_NATIFS.filter((f) => disponibles.includes(f));
    if (formats.length === 0) return null;
    const detecteur = new Detecteur({ formats: [...formats] });
    return async (video) => {
      const trouves = await detecteur.detect(video);
      return trouves.find((t) => t.rawValue?.trim())?.rawValue?.trim() ?? null;
    };
  } catch {
    return null;
  }
}

/** Le gris de chaque pixel, ce que lit zxing (ponderation de la luminance). */
export function niveauxDeGris(rgba: Uint8ClampedArray, largeur: number, hauteur: number): Uint8ClampedArray {
  const gris = new Uint8ClampedArray(largeur * hauteur);
  for (let i = 0, j = 0; i < gris.length; i++, j += 4) {
    gris[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000;
  }
  return gris;
}

/** zxing, charge a la demande : une image en gris donne un code, ou rien. */
export async function decodeurZxing(): Promise<(gris: Uint8ClampedArray, largeur: number, hauteur: number) => string | null> {
  const zx = await import('@zxing/library');
  const lecteur = new zx.MultiFormatReader();
  lecteur.setHints(new Map<import('@zxing/library').DecodeHintType, unknown>([
    [zx.DecodeHintType.POSSIBLE_FORMATS, [
      zx.BarcodeFormat.EAN_13, zx.BarcodeFormat.EAN_8, zx.BarcodeFormat.UPC_A, zx.BarcodeFormat.UPC_E,
      zx.BarcodeFormat.CODE_128, zx.BarcodeFormat.CODE_39, zx.BarcodeFormat.ITF,
    ]],
    [zx.DecodeHintType.TRY_HARDER, true],
  ]));
  return (gris, largeur, hauteur) => {
    try {
      const source = new zx.RGBLuminanceSource(gris, largeur, hauteur);
      const texte = lecteur.decodeWithState(new zx.BinaryBitmap(new zx.HybridBinarizer(source))).getText().trim();
      return texte || null;
    } catch {
      // zxing signale « rien trouve » par une exception : c'est le cas courant.
      return null;
    }
  };
}

async function lecteurZxing(): Promise<LecteurCodeBarres> {
  const decoder = await decodeurZxing();
  return async (video, canvas) => {
    const l0 = video.videoWidth, h0 = video.videoHeight;
    if (!l0 || !h0) return null;
    const echelle = Math.min(1, LARGEUR_MAX / l0);
    const l = Math.round(l0 * echelle), h = Math.round(h0 * echelle);
    canvas.width = l;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, l, h);
    return decoder(niveauxDeGris(ctx.getImageData(0, 0, l, h).data, l, h), l, h);
  };
}

/** Le meilleur lecteur disponible : celui du navigateur, sinon zxing. */
export async function creerLecteurCodeBarres(): Promise<LecteurCodeBarres> {
  return (await lecteurNatif()) ?? lecteurZxing();
}
