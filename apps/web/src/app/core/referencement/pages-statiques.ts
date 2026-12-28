// core/referencement/pages-statiques.ts — une page HTML par page publique,
// pour les moteurs de recherche (2026-12-28).
//
// Le site est une application : la page envoyee est vide, et tout son texte
// arrive par JavaScript. Google finit par l'executer, mais plus tard et pas
// toujours ; les autres moteurs et les apercus de WhatsApp ou Facebook, jamais.
//
// Apres la compilation (Dockerfile), chaque page publique recoit donc sa
// propre copie d'index.html : son titre, sa description, son adresse de
// reference, et un texte lisible tout de suite — un titre, une phrase, les
// liens vers les autres pages. L'application se charge par-dessus, comme
// avant ; sur un reseau lent, ce texte s'affiche en attendant.
//
// Ce fichier n'ecrit rien sur le disque : scripts/pages-referencement.ts le
// fait. Les textes sont ceux de SEO.PAGES (fr.json), les memes que ceux que
// l'application met une fois chargee (ReferencementService).
import { PAGES_PUBLIQUES_REFERENCEES, type PagePubliqueReferencee } from '@baobaoheath/shared-types';

export interface TextesPage {
  TITRE: string;
  DESCRIPTION: string;
  H1: string;
}

export interface TextesReferencement {
  PAGES: Record<string, TextesPage>;
  NAV: string;
}

export interface OptionsPagesStatiques {
  /** Le nom de la plateforme (SITE_NOM). */
  nom: string;
  /** L'adresse du site, sans barre finale (SITE_URL). */
  url: string;
  textes: TextesReferencement;
}

/** Le dossier des pages, dans le site compile ; nginx les y cherche. */
export const DOSSIER_PAGES = 'pages-publiques';

export function echapperHtml(texte: string): string {
  return texte
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Le fichier d'une page : pages-publiques/faq.html ; l'accueil : accueil.html. */
export function fichierDeLaPage(page: PagePubliqueReferencee): string {
  return `${DOSSIER_PAGES}/${page.chemin || 'accueil'}.html`;
}

function textesDe(page: PagePubliqueReferencee, textes: TextesReferencement): TextesPage {
  const t = textes.PAGES[page.cle];
  if (!t?.TITRE || !t.DESCRIPTION || !t.H1) throw new Error(`SEO.PAGES.${page.cle} incomplet`);
  return t;
}

/** Remplace une seule fois, et echoue si le motif manque : index.html a change. */
function remplacerUneFois(html: string, motif: RegExp, valeur: string, nomMotif: string): string {
  const trouves = html.match(new RegExp(motif.source, 'g'))?.length ?? 0;
  if (trouves !== 1) throw new Error(`index.html : ${nomMotif} trouve ${trouves} fois au lieu d'une`);
  return html.replace(motif, (_tout, avant: string, apres: string) => `${avant}${valeur}${apres}`);
}

/** Le texte lu sans JavaScript : le nom, le titre, une phrase, les autres pages. */
export function contenuStatique(page: PagePubliqueReferencee, options: OptionsPagesStatiques): string {
  const { nom, textes } = options;
  const t = textesDe(page, textes);
  const liens = PAGES_PUBLIQUES_REFERENCEES
    .filter((p) => p.chemin !== page.chemin)
    .map((p) => `<li><a href="/${p.chemin}" style="color:#1b5e35">${echapperHtml(textesDe(p, textes).H1)}</a></li>`)
    .join('');
  return [
    '<div style="max-width:720px;margin:0 auto;padding:48px 20px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2a24;line-height:1.6">',
    `<p style="margin:0 0 24px;font-weight:700;font-size:18px">${echapperHtml(nom)}</p>`,
    `<h1 style="margin:0 0 12px;font-size:28px;line-height:1.25">${echapperHtml(t.H1)}</h1>`,
    `<p style="margin:0 0 32px">${echapperHtml(t.DESCRIPTION.replaceAll('{{nom}}', nom))}</p>`,
    `<nav aria-label="${echapperHtml(textes.NAV)}"><ul style="list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px 20px">${liens}</ul></nav>`,
    '</div>',
  ].join('');
}

/** La copie d'index.html propre a une page publique. */
export function pageStatique(index: string, page: PagePubliqueReferencee, options: OptionsPagesStatiques): string {
  const { nom, url, textes } = options;
  const t = textesDe(page, textes);
  const titre = echapperHtml(t.TITRE.replaceAll('{{nom}}', nom));
  const description = echapperHtml(t.DESCRIPTION.replaceAll('{{nom}}', nom));
  const adresse = echapperHtml(`${url}/${page.chemin}`);

  let html = index;
  html = remplacerUneFois(html, /(<title>)[^<]*(<\/title>)/, titre, 'le titre');
  html = remplacerUneFois(html, /(<meta name="description" content=")[^"]*(")/, description, 'la description');
  html = remplacerUneFois(html, /(<meta property="og:title" content=")[^"]*(")/, titre, 'og:title');
  html = remplacerUneFois(html, /(<meta property="og:description" content=")[^"]*(")/, description, 'og:description');
  html = remplacerUneFois(html, /(<meta property="og:url" content=")[^"]*(")/, adresse, 'og:url');
  html = remplacerUneFois(html, /(<link rel="canonical" href=")[^"]*(")/, adresse, "l'adresse de reference");
  html = remplacerUneFois(html, /(<app-root>)\s*(<\/app-root>)/, contenuStatique(page, options), 'app-root');
  return html;
}

/** Toutes les pages publiques, avec le fichier de chacune. */
export function pagesStatiques(index: string, options: OptionsPagesStatiques): { fichier: string; html: string }[] {
  return PAGES_PUBLIQUES_REFERENCEES.map((page) => ({ fichier: fichierDeLaPage(page), html: pageStatique(index, page, options) }));
}
