// S4 : la taille **reelle** d'une image recue, en pixels.
//
// La limite de poids (quelques megaoctets) ne suffit pas : un PNG de 8 Mo peut
// annoncer 16 000 x 16 000 pixels, presque tous identiques, qui compressent
// tres bien. Decode, il occupe plus d'un gigaoctet de memoire - de quoi faire
// tomber l'API avec une seule photo de profil. `sharp` accepte par defaut
// jusqu'a 268 millions de pixels.
//
// 64 millions : au-dessus des photos de telephone (50 Mpx au plus en mode
// courant), tres en dessous du defaut. Au-dela, sharp refuse avant de decoder.
export const IMAGE_PIXELS_MAX = 64_000_000;

/** A passer a chaque `sharp(...)` qui lit une image venue d'une personne. */
export const LECTURE_IMAGE = { limitInputPixels: IMAGE_PIXELS_MAX } as const;
