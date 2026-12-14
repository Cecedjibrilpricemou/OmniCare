// Les graphiques des tableaux de bord (2026-12-14) : ce qui se calcule.
//
// Des graphiques en HTML et CSS, sans bibliotheque : des barres fines posees
// sur un axe, une infobulle, et toujours un tableau avec les memes chiffres.

/** Une serie : son nom. Sa couleur vient de sa place (1re, 2e, 3e), jamais du hasard. */
export interface SerieGraphique { libelle: string }

/**
 * Les graduations de l'axe : 0, puis un pas rond (1, 2 ou 5 fois une puissance
 * de dix), jusqu'a couvrir le maximum. Cinq graduations au plus ; des nombres
 * entiers, puisqu'on compte des personnes et des actes.
 */
export function graduations(max: number): number[] {
  if (!(max > 0)) return [0];
  const brut = max / 4;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const pas = Math.max(1, [1, 2, 5, 10].map((m) => m * puissance).find((s) => s >= brut) ?? brut);
  const haut = Math.ceil(max / pas) * pas;
  const sortie: number[] = [];
  for (let i = 0; i * pas <= haut; i++) sortie.push(i * pas);
  return sortie;
}

/** Un nombre d'axe : en entier sous 10 000, abrege au-dela (12,5 k ; 4,2 M). */
export function nombreAxe(v: number, max: number, langue: string): string {
  const locale = langue === 'en' ? 'en-US' : 'fr-FR';
  const format = max >= 10_000
    ? new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
    : new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  return format.format(v).replace(/\u202f|\u00a0/g, ' ');
}

/** La part d'une valeur dans un total, en % arrondi. */
export function part(valeur: number, total: number): number {
  return total > 0 ? Math.round((valeur * 100) / total) : 0;
}

/** L'evolution par rapport a une base, en % arrondi ; null sans base. */
export function evolution(valeur: number, base: number): number | null {
  if (!(base > 0)) return null;
  return Math.round(((valeur - base) * 100) / base);
}

/** Une etiquette sur deux, trois ou cinq, pour que l'axe reste lisible. */
export function pasEtiquettes(nombre: number): number {
  return nombre > 24 ? 5 : nombre > 12 ? 3 : 1;
}
