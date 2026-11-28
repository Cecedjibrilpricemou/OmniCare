// La lecture d'un code-barres par la camera (2026-11-28).
//
// Ce que ce fichier tient :
//   - le lecteur du navigateur sert quand il existe et connait nos formats ;
//     sinon, rien (zxing prend le relais) ;
//   - zxing lit **pour de vrai** un EAN-13 dessine pixel par pixel, comme
//     l'image d'une webcam : la bibliotheque est bien branchee ;
//   - une image sans code ne donne rien, sans lever d'erreur.
import { decodeurZxing, lecteurNatif, niveauxDeGris } from './lecteur-code-barres';

// ── Un EAN-13 dessine selon la norme (GS1) ──────────────────────────
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITE = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** Les 12 premiers chiffres, completes de leur cle de controle. */
function ean13(douze: string): string {
  const somme = [...douze].reduce((s, c, i) => s + Number(c) * (i % 2 === 0 ? 1 : 3), 0);
  return douze + ((10 - (somme % 10)) % 10);
}

/** Les 95 modules de l'EAN-13 : 1 = barre noire. */
function modules(code: string): string {
  const d = [...code].map(Number);
  const gauche = d.slice(1, 7).map((c, i) => (PARITE[d[0]][i] === 'L' ? L : G)[c]).join('');
  const droite = d.slice(7).map((c) => R[c]).join('');
  return `101${gauche}01010${droite}101`;
}

/** L'image en gris : marge blanche, 3 pixels par module, 60 de haut. */
function image(code: string): { gris: Uint8ClampedArray; largeur: number; hauteur: number } {
  const bits = '0'.repeat(12) + modules(code) + '0'.repeat(12);
  const largeur = bits.length * 3, hauteur = 60;
  const gris = new Uint8ClampedArray(largeur * hauteur);
  for (let y = 0; y < hauteur; y++) {
    for (let x = 0; x < largeur; x++) gris[y * largeur + x] = bits[Math.floor(x / 3)] === '1' ? 0 : 255;
  }
  return { gris, largeur, hauteur };
}

describe('zxing lit un vrai code-barres', () => {
  it('un EAN-13 de boite', async () => {
    const code = ean13('340093000001');
    expect(code).toBe('3400930000014');
    const { gris, largeur, hauteur } = image(code);
    const lire = await decodeurZxing();
    expect(lire(gris, largeur, hauteur)).toBe(code);
  });

  it('une image sans code ne donne rien, sans erreur', async () => {
    const lire = await decodeurZxing();
    expect(lire(new Uint8ClampedArray(300 * 60).fill(255), 300, 60)).toBeNull();
  });
});

describe('niveauxDeGris', () => {
  it('blanc, noir, et le vert pese plus que le bleu', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
    const gris = niveauxDeGris(rgba, 4, 1);
    expect(gris[0]).toBe(255);
    expect(gris[1]).toBe(0);
    expect(gris[2]).toBeGreaterThan(gris[3]);
  });
});

describe('le lecteur du navigateur', () => {
  const video = {} as HTMLVideoElement;
  const canvas = {} as HTMLCanvasElement;

  function navigateur(formats: string[], lus: Array<{ rawValue?: string }>) {
    const crees: string[][] = [];
    class FauxDetecteur {
      static getSupportedFormats = async () => formats;
      constructor(o: { formats: string[] }) { crees.push(o.formats); }
      detect = async () => lus;
    }
    return { global: { BarcodeDetector: FauxDetecteur as never }, crees };
  }

  it('absent (Chrome sur Windows) : rien, zxing prendra le relais', async () => {
    expect(await lecteurNatif({})).toBeNull();
  });

  it('present (Chrome sur Android) : il lit, sur les seuls formats des boites', async () => {
    const { global, crees } = navigateur(['qr_code', 'ean_13', 'code_128'], [{ rawValue: ' 3400930000014 ' }]);
    const lire = await lecteurNatif(global);
    expect(lire).not.toBeNull();
    expect(crees[0]).toEqual(['ean_13', 'code_128']);
    expect(await lire!(video, canvas)).toBe('3400930000014');
  });

  it('present mais sans nos formats : rien', async () => {
    const { global } = navigateur(['qr_code'], []);
    expect(await lecteurNatif(global)).toBeNull();
  });

  it('rien dans l image : rien', async () => {
    const { global } = navigateur(['ean_13'], []);
    const lire = await lecteurNatif(global);
    expect(await lire!(video, canvas)).toBeNull();
  });
});
