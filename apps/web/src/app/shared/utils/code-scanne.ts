// Ce que la douchette a vraiment voulu taper (2026-11-28).
//
// **Le piege du clavier francais.** Une douchette envoie les touches d'un
// clavier anglais (QWERTY). Sur un ordinateur regle en francais (AZERTY), la
// rangee des chiffres sans Majuscule donne « & é " ' ( - è _ ç à » : le code
// 3400930000017 arrive en « "'ààç"ààààà&è » et ne correspond a rien. On
// remet les chiffres a leur place.
//
// La conversion ne joue que si la saisie n'est faite que de ces signes et de
// chiffres, avec au moins un signe propre a l'AZERTY : un code a lettres
// (« VE-2026-000123 ») ou un nom de produit reste tel quel.

/** La rangee des chiffres d'un clavier AZERTY, sans Majuscule. */
const RANGEE_AZERTY: Readonly<Record<string, string>> = {
  '&': '1', 'é': '2', '"': '3', "'": '4', '(': '5', '-': '6', 'è': '7', '_': '8', 'ç': '9', 'à': '0',
};

/** Le code lu, espaces et retours de la douchette retires, chiffres retablis. */
export function codeScanne(saisie: string): string {
  const brut = (saisie ?? '').replace(/\s+/g, '');
  const queDesChiffresAzerty = /^[0-9&é"'(\-è_çà]+$/.test(brut) && /[&é"'(è_çà]/.test(brut);
  return queDesChiffresAzerty ? [...brut].map((c) => RANGEE_AZERTY[c] ?? c).join('') : brut;
}
