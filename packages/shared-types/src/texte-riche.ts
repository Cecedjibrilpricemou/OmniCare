// packages/shared-types/src/texte-riche.ts
//
// Les textes mis en forme du site public (lot B, 2026-12-13).
//
// **Une mise en forme « comme WhatsApp »**, ecrite dans le texte lui-meme :
//
//   *gras*            _italique_
//   # Titre           ## Sous-titre        (au debut d'une ligne)
//   - un point        1. un point numerote (au debut d'une ligne)
//   [texte du lien](https://adresse)
//   une ligne vide separe deux paragraphes.
//
// **Jamais de code de page web.** Le texte reste du texte : l'API refuse
// toute balise, et le site le transforme lui-meme en titres, listes et mots
// en gras, element par element. Aucune chaine n'est jamais injectee comme
// HTML : rien de ce que l'on ecrit ici ne peut s'executer dans une page.
//
// **Des liens surs seulement** : https, e-mail, telephone, ou une page du
// site. Un autre lien est refuse a la publication, et affiche comme du
// texte s'il arrivait quand meme.
//
// Une seule implementation, lue par l'API (les regles) et par le site
// (l'affichage et l'apercu).

/**
 * Les textes qui acceptent la mise en forme : les textes longs des pages
 * publiques. Ailleurs (boutons, menus, messages), elle casserait l'ecran :
 * les reperes s'y afficheraient tels quels.
 */
const TEXTES_RICHES: readonly RegExp[] = [
  /^PUBLIC\.FAQ\.(LEAD|CONTACT_TEXT)$/,
  /^PUBLIC\.FAQ\.[A-Z0-9_]+\.[A-Z0-9_]+\.ANSWER$/,
  /^PUBLIC\.ABOUT\.(LEAD|PROBLEM|MISSION|PANEL_TEXT)$/,
  /^PUBLIC\.SECURITY\.(LEAD|RIGHTS_TEXT)$/,
  /^PUBLIC\.PROS\.(LEAD|JOIN_SUB|PANEL_TEXT)$/,
  /^PUBLIC\.(ABOUT|SECURITY|PROS)\.[A-Z0-9_]+\.TEXT$/,
  /^LANDING\.(HERO_DESC|STRUCT_SUB|HOW_SUB|CTA_SUB|FOOTER_DESC)$/,
  /^LANDING\.HOW_STEP[0-9]+_DESC$/,
];

export function estTexteRiche(cle: string): boolean {
  return TEXTES_RICHES.some((r) => r.test(cle));
}

/** Un morceau de texte, avec sa mise en forme. */
export interface SegmentRiche {
  texte: string;
  gras?: true;
  italique?: true;
  /** L'adresse d'un lien, deja verifiee. */
  lien?: string;
}

export type BlocRiche =
  | { type: 'paragraphe'; lignes: SegmentRiche[][] }
  | { type: 'titre'; niveau: 1 | 2; contenu: SegmentRiche[] }
  | { type: 'puces'; elements: SegmentRiche[][] }
  | { type: 'numeros'; elements: SegmentRiche[][] };

/**
 * Une adresse de lien acceptee :
 *   - https://... ;
 *   - mailto:nom@domaine ;
 *   - tel:+224... ;
 *   - une page du site : /faq, /securite#droits. Jamais `//` ni `/\` au
 *     debut : les navigateurs les lisent comme un autre site.
 */
export function lienAutorise(adresse: string): boolean {
  return /^https:\/\/[^\s<>"'\\]+$/i.test(adresse)
    || /^mailto:[^\s@<>"'\\]+@[^\s@<>"'\\]+$/i.test(adresse)
    || /^tel:\+?[0-9][0-9.-]{2,19}$/i.test(adresse)
    || /^\/(?![/\\])[A-Za-z0-9\-._~/?#=&%]*$/.test(adresse);
}

const LIEN = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;

/** Les adresses de lien refusees dans un texte, sans doublon. */
export function liensInterdits(texte: string): string[] {
  return [...new Set([...texte.matchAll(LIEN)].map((m) => m[2]!).filter((a) => !lienAutorise(a)))];
}

/**
 * Le gras `*mot*` et l'italique `_mot_` : le repere colle au mot, et n'est
 * pas au milieu d'un mot (`nom_de_fichier`, `2*3*4` restent tels quels).
 */
const EN_LIGNE = new RegExp(
  LIEN.source
  + '|(?<![\\p{L}\\p{N}*])\\*(?=\\S)([^*\\n]*?\\S)\\*(?![\\p{L}\\p{N}*])'
  + '|(?<![\\p{L}\\p{N}_])_(?=\\S)([^_\\n]*?\\S)_(?![\\p{L}\\p{N}_])',
  'gu',
);

type Marques = Omit<SegmentRiche, 'texte'>;

function enLigne(texte: string, marques: Marques = {}): SegmentRiche[] {
  const segments: SegmentRiche[] = [];
  const ajouter = (t: string, m: Marques = marques) => { if (t) segments.push({ texte: t, ...m }); };
  let depuis = 0;
  for (const m of texte.matchAll(new RegExp(EN_LIGNE.source, EN_LIGNE.flags))) {
    ajouter(texte.slice(depuis, m.index));
    depuis = m.index! + m[0].length;
    if (m[1] !== undefined) {
      // Un lien : son texte reste simple ; une adresse refusee reste du texte.
      if (lienAutorise(m[2]!)) ajouter(m[1], { ...marques, lien: m[2]! });
      else ajouter(m[0]);
    } else if (m[3] !== undefined) {
      segments.push(...enLigne(m[3], { ...marques, gras: true }));
    } else {
      segments.push(...enLigne(m[4]!, { ...marques, italique: true }));
    }
  }
  ajouter(texte.slice(depuis));
  return segments;
}

const PUCE = /^\s*[-•]\s+(.*)$/;
const NUMERO = /^\s*\d{1,3}[.)]\s+(.*)$/;
const TITRE = /^\s*(#{1,2})\s+(.*)$/;

/** Le texte, decoupe en titres, paragraphes et listes. */
export function analyserTexteRiche(texte: string): BlocRiche[] {
  const blocs: BlocRiche[] = [];
  // Le bloc en cours : modifie aussi par `fermer`, d'ou le type ecrit en entier.
  let courant = null as BlocRiche | null;
  const fermer = () => { if (courant) blocs.push(courant); courant = null; };

  for (const ligne of texte.replace(/\r\n?/g, '\n').split('\n')) {
    if (!ligne.trim()) { fermer(); continue; }
    const titre = TITRE.exec(ligne);
    const puce = PUCE.exec(ligne);
    const numero = NUMERO.exec(ligne);
    if (titre) {
      fermer();
      blocs.push({ type: 'titre', niveau: titre[1]!.length as 1 | 2, contenu: enLigne(titre[2]!.trim()) });
    } else if (puce || numero) {
      const type = puce ? 'puces' : 'numeros';
      const element = enLigne((puce ?? numero)![1]!.trim());
      if (courant?.type !== type) { fermer(); courant = { type, elements: [] }; }
      (courant as { elements: SegmentRiche[][] }).elements.push(element);
    } else {
      if (courant?.type !== 'paragraphe') { fermer(); courant = { type: 'paragraphe', lignes: [] }; }
      (courant as { lignes: SegmentRiche[][] }).lignes.push(enLigne(ligne.trim()));
    }
  }
  fermer();
  return blocs;
}
