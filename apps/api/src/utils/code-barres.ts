// Code-barres Code 128 (jeu B), dessine en SVG, sans dependance.
//
// Sert au numero du reçu de vente : le ticket ressemble a ceux des officines,
// et une douchette relit le numero. Le jeu B couvre les caracteres imprimables
// ASCII (32 a 126), ce qui suffit a « VE-2026-000123 ».
//
// La table est celle de la norme ISO/IEC 15417 : pour chaque valeur, la largeur
// en modules des barres et des espaces, en alternance, barre d'abord. Les tests
// (`tests/code-barres.test.ts`) verifient ses invariants : 11 modules par
// symbole (13 pour l'arret), des barres totalisant un nombre pair de modules,
// et aucun symbole en double.

export const MOTIFS_CODE128: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232',
];
export const ARRET_CODE128 = '2331112';
const DEBUT_B = 104;

/** Les valeurs du symbole : depart B, donnees, cle de controle (modulo 103). */
export function valeursCode128B(texte: string): number[] {
  const donnees = [...texte].map((c) => {
    const code = c.charCodeAt(0);
    if (code < 32 || code > 126) throw new Error(`Caractere hors du jeu B : ${JSON.stringify(c)}`);
    return code - 32;
  });
  const somme = donnees.reduce((s, v, i) => s + v * (i + 1), DEBUT_B);
  return [DEBUT_B, ...donnees, somme % 103];
}

/**
 * Le SVG du code-barres. `module` est la largeur d'une barre fine, en unites
 * SVG ; la zone calme de dix modules de chaque cote est comprise.
 */
export function codeBarresSvg(texte: string, hauteur = 46, module = 1.6): string {
  const motifs = [...valeursCode128B(texte).map((v) => MOTIFS_CODE128[v]), ARRET_CODE128];
  const calme = 10;
  let x = calme;
  const barres: string[] = [];
  for (const motif of motifs) {
    [...motif].forEach((l, i) => {
      const largeur = Number(l);
      if (i % 2 === 0) barres.push(`<rect x="${(x * module).toFixed(2)}" y="0" width="${(largeur * module).toFixed(2)}" height="${hauteur}"/>`);
      x += largeur;
    });
  }
  const largeurTotale = ((x + calme) * module).toFixed(2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largeurTotale} ${hauteur}" width="${largeurTotale}" height="${hauteur}" role="img" aria-label="${texte.replace(/[<>"&]/g, '')}" shape-rendering="crispEdges">${barres.join('')}</svg>`;
}
