// features/admin/textes-site — les boutons de mise en forme (lot B, 2026-12-13).
//
// Chaque bouton ajoute les reperes « comme WhatsApp » autour de la selection,
// ou au debut des lignes choisies ; un second clic sur un titre ou une liste
// les retire. Le texte reste du texte : l'apercu montre le resultat.

export type Format = 'gras' | 'italique' | 'titre' | 'soustitre' | 'puces' | 'numeros';

export interface Edition {
  texte: string;
  /** La selection apres le geste, pour continuer a ecrire. */
  debut: number;
  fin: number;
}

const MARQUES: Record<'gras' | 'italique', string> = { gras: '*', italique: '_' };
/** Un debut de ligne deja mis en forme : titre, puce ou numero. */
const PREFIXE = /^(#{1,2}\s+|[-•]\s+|\d{1,3}[.)]\s+)/;

/**
 * Gras ou italique autour de la selection. Les espaces du bord restent
 * dehors : `* mot *` ne serait pas lu. Sans selection, un mot d'exemple
 * est insere et selectionne.
 */
function entourer(texte: string, debut: number, fin: number, format: 'gras' | 'italique', exemple: string): Edition {
  let d = debut;
  let f = fin;
  while (d < f && /\s/.test(texte[d]!)) d++;
  while (f > d && /\s/.test(texte[f - 1]!)) f--;
  const m = MARQUES[format];
  const choisi = d < f ? texte.slice(d, f) : exemple;
  return { texte: texte.slice(0, d) + m + choisi + m + texte.slice(f), debut: d + 1, fin: d + 1 + choisi.length };
}

/** Les lignes touchees par la selection, en entier. */
function lignes(texte: string, debut: number, fin: number): { d: number; f: number } {
  const d = debut === 0 ? 0 : texte.lastIndexOf('\n', debut - 1) + 1;
  // Une selection qui finit juste apres un retour a la ligne s'arrete a la ligne d'avant.
  const finUtile = fin > debut && texte[fin - 1] === '\n' ? fin - 1 : Math.max(fin, debut);
  const apres = texte.indexOf('\n', finUtile);
  return { d, f: apres === -1 ? texte.length : apres };
}

function prefixer(texte: string, debut: number, fin: number, format: 'titre' | 'soustitre' | 'puces' | 'numeros'): Edition {
  const { d, f } = lignes(texte, debut, fin);
  const choisies = texte.slice(d, f).split('\n');
  const voulu = (i: number) =>
    format === 'titre' ? '# ' : format === 'soustitre' ? '## ' : format === 'puces' ? '- ' : `${i + 1}. `;
  const deja = (l: string) =>
    format === 'titre' ? /^#\s+/.test(l) : format === 'soustitre' ? /^##\s+/.test(l)
    : format === 'puces' ? /^[-•]\s+/.test(l) : /^\d{1,3}[.)]\s+/.test(l);
  const pleines = choisies.filter((l) => l.trim());
  // Tout est deja dans ce format : le geste le retire.
  const retirer = pleines.length > 0 && pleines.every(deja);
  let rang = 0;
  const nouvelles = choisies.map((l) => {
    if (!l.trim()) return l;
    const nu = l.replace(PREFIXE, '');
    return retirer ? nu : voulu(rang++) + nu;
  });
  const bloc = nouvelles.join('\n');
  return { texte: texte.slice(0, d) + bloc + texte.slice(f), debut: d, fin: d + bloc.length };
}

export function mettreEnForme(texte: string, debut: number, fin: number, format: Format, exemple = 'texte'): Edition {
  return format === 'gras' || format === 'italique'
    ? entourer(texte, debut, fin, format, exemple)
    : prefixer(texte, debut, fin, format);
}

/**
 * L'adresse tapee par l'admin, completee : `www.site.gn` devient
 * `https://www.site.gn`, une adresse e-mail `mailto:`, un numero `tel:`.
 */
export function completerAdresse(saisie: string): string {
  const a = saisie.trim();
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(a)) return `mailto:${a}`;
  if (/^\+?[0-9][0-9 .-]{5,}$/.test(a)) return `tel:${a.replace(/[\s.-]/g, '')}`;
  if (/^www\./i.test(a)) return `https://${a}`;
  return a;
}

/** Un lien `[texte](adresse)` sur la selection ; sans selection, l'adresse sert de texte. */
export function ajouterLien(texte: string, debut: number, fin: number, adresse: string): Edition {
  const choisi = texte.slice(debut, fin).replace(/[[\]\n]/g, ' ').trim();
  const libelle = choisi || adresse.replace(/^(mailto:|tel:|https:\/\/)/, '');
  const lien = `[${libelle}](${adresse})`;
  return { texte: texte.slice(0, debut) + lien + texte.slice(fin), debut: debut + lien.length, fin: debut + lien.length };
}
