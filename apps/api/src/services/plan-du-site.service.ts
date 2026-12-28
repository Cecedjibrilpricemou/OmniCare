// src/services/plan-du-site.service.ts — le plan du site pour les moteurs de
// recherche (/sitemap.xml du front-office, 2026-12-28).
//
// Les pages publiques (PAGES_PUBLIQUES_REFERENCEES, la liste que le site
// utilise aussi) et la page de chaque pharmacie ouverte au public : c'est ce
// qu'une personne cherche le plus souvent (« pharmacie Kaloum », « pharmacie
// de garde Conakry »).
//
// Rien d'autre : ni l'espace patient, ni les cliniques (elles n'ont pas de
// page a elles), ni une structure fermee ou supprimee.
import { PAGES_PUBLIQUES_REFERENCEES } from '@baobaoheath/shared-types';

import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { withCache } from '../utils/cache';

/** Une heure : une pharmacie qui ouvre apparait le jour meme, sans charger la base. */
export const DUREE_CACHE_PLAN_S = 3_600;
/** Garde-fou, loin des 50 000 adresses qu'un plan du site peut porter. */
export const PHARMACIES_MAX = 10_000;

/** Les caracteres qu'une adresse ne peut pas porter telle quelle en XML. */
function echapperXml(texte: string): string {
  return texte
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** L'adresse du front-office, sans barre finale. */
export function adresseDuSite(): string {
  return env.FRONTEND_URL.trim().replace(/\/+$/, '');
}

/** Les adresses du plan : les pages publiques, puis une par pharmacie ouverte. */
export async function adressesDuPlan(): Promise<string[]> {
  const base = adresseDuSite();
  const pharmacies = await prisma.structureSante.findMany({
    // Le meme filtre que la page d'une officine (catalogueDe), et en plus les
    // structures supprimees : leur page n'a plus a etre proposee.
    where: { type: 'PHARMACIE', estActive: true, supprimeeLe: null },
    select: { id: true },
    orderBy: { creeLe: 'asc' },
    take: PHARMACIES_MAX,
  });
  return [
    ...PAGES_PUBLIQUES_REFERENCEES.map((p) => (p.chemin ? `${base}/${p.chemin}` : `${base}/`)),
    ...pharmacies.map((p) => `${base}/pharmacie/${encodeURIComponent(p.id)}`),
  ];
}

/** Le document XML du plan du site (protocole sitemaps.org). */
export function planEnXml(adresses: readonly string[]): string {
  const lignes = adresses.map((a) => `  <url><loc>${echapperXml(a)}</loc></url>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...lignes,
    '</urlset>',
    '',
  ].join('\n');
}

/** Le plan du site, garde une heure. */
export function planDuSite(): Promise<string> {
  return withCache('plan-du-site', DUREE_CACHE_PLAN_S, async () => planEnXml(await adressesDuPlan()));
}
