// services/seuils-stock-lecture.ts — les seuils du stock d'une structure, en
// lecture seule (lot B des parametres, 2026-12-15).
//
// A part du service qui les change : la vente, l'approvisionnement et le
// catalogue les lisent sans dependre de lui (pas d'import circulaire).
import { prisma } from '../config/prisma';

/** Le seuil d'alerte d'un produit nouveau, sans reglage de l'officine. */
export const SEUIL_ALERTE_PLATEFORME = 10;

/** Le delai d'alerte de peremption de la plateforme : STOCK_PEREMPTION_ALERTE_JOURS, 90 sans elle. */
export function delaiPeremptionPlateforme(): number {
  const n = Number(process.env.STOCK_PEREMPTION_ALERTE_JOURS ?? 90);
  return Number.isInteger(n) && n > 0 ? n : 90;
}

/** 2026-12-26 : la marge d'un produit nouveau, sans reglage de l'officine (ancien defaut de la plateforme). */
export const MARGE_DEFAUT_PLATEFORME_PCT = 15;

export interface Seuils {
  seuilAlerteDefaut: number;
  delaiPeremptionJours: number;
  margeDefautPct: number;
}

/** Les seuils d'une structure : les siens, ou ceux de la plateforme. */
export async function seuilsDe(idStructure: string): Promise<Seuils> {
  const s = await prisma.seuilsStock.findUnique({
    where: { idStructure },
    select: { seuilAlerteDefaut: true, delaiPeremptionJours: true, margeDefautPct: true },
  });
  return s ?? { seuilAlerteDefaut: SEUIL_ALERTE_PLATEFORME, delaiPeremptionJours: delaiPeremptionPlateforme(), margeDefautPct: MARGE_DEFAUT_PLATEFORME_PCT };
}
