// services/chiffre-equipes.service.ts — ce que vend chaque equipe d'une
// pharmacie, jour et nuit (2026-12-05).
//
// Une vente compte pour l'equipe de l'heure ou elle est faite ; un
// remboursement, pour l'equipe de l'heure ou il est rendu (comme le chiffre du
// jour, EF-08-07). Ventes annulees et en attente exclues.
import { StatutVente } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type { ChiffreGardeView, EquipeSoins } from '@baobaoheath/shared-types';
import { gardeA, gardePrecedente, heuresDe, type Garde } from './gardes.service';

export type ChiffreEquipe = { equipe: EquipeSoins; chiffreAffairesGnf: number; nombreVentesPayees: number };

/** Le chiffre de chaque equipe sur une periode ; idVendeur limite a ses propres ventes. */
export async function chiffreParEquipe(idStructure: string, debut: Date, fin: Date, idVendeur?: string): Promise<ChiffreEquipe[]> {
  const periode = { gte: debut, lt: fin };
  const [ventes, rendus, h] = await Promise.all([
    prisma.venteComptoir.findMany({
      where: { idStructure, statut: StatutVente.PAYEE, creeLe: periode, ...(idVendeur ? { idVendeur } : {}) },
      select: { creeLe: true, montantNetGnf: true },
    }),
    prisma.remboursementVente.findMany({
      where: { idStructure, creeLe: periode, ...(idVendeur ? { idAuteur: idVendeur } : {}) },
      select: { creeLe: true, montantGnf: true },
    }),
    heuresDe(idStructure),
  ]);
  const cumul: Record<EquipeSoins, ChiffreEquipe> = {
    JOUR: { equipe: 'JOUR', chiffreAffairesGnf: 0, nombreVentesPayees: 0 },
    NUIT: { equipe: 'NUIT', chiffreAffairesGnf: 0, nombreVentesPayees: 0 },
  };
  for (const v of ventes) {
    const c = cumul[gardeA(v.creeLe, h).equipe];
    c.chiffreAffairesGnf += v.montantNetGnf;
    c.nombreVentesPayees += 1;
  }
  for (const r of rendus) cumul[gardeA(r.creeLe, h).equipe].chiffreAffairesGnf -= r.montantGnf;
  return [cumul.JOUR, cumul.NUIT];
}

async function chiffreDeLaGarde(idStructure: string, g: Garde, maintenant: Date, idVendeur?: string): Promise<ChiffreGardeView> {
  const periode = { gte: g.debut, lt: new Date(Math.min(g.fin.getTime(), maintenant.getTime() + 1)) };
  const [ventes, rendus] = await Promise.all([
    prisma.venteComptoir.aggregate({
      where: { idStructure, statut: StatutVente.PAYEE, creeLe: periode, ...(idVendeur ? { idVendeur } : {}) },
      _sum: { montantNetGnf: true },
      _count: true,
    }),
    prisma.remboursementVente.aggregate({
      where: { idStructure, creeLe: periode, ...(idVendeur ? { idAuteur: idVendeur } : {}) },
      _sum: { montantGnf: true },
    }),
  ]);
  return {
    equipe: g.equipe,
    debut: g.debut.toISOString(),
    fin: g.fin.toISOString(),
    chiffreGnf: (ventes._sum.montantNetGnf ?? 0) - (rendus._sum.montantGnf ?? 0),
    nombreVentes: ventes._count,
  };
}

/** La garde en cours (jusqu'a maintenant) et la precedente, pour le tableau de bord. */
export async function chiffresDesGardes(idStructure: string, maintenant: Date, idVendeur?: string) {
  const h = await heuresDe(idStructure);
  const enCours = gardeA(maintenant, h);
  const [gardeEnCours, precedente] = await Promise.all([
    chiffreDeLaGarde(idStructure, enCours, maintenant, idVendeur),
    chiffreDeLaGarde(idStructure, gardePrecedente(enCours, h), maintenant, idVendeur),
  ]);
  return { gardeEnCours, gardePrecedente: precedente };
}

/** Une session ouverte pendant une garde terminee est a cloturer. */
export async function etatGardeSession(idStructure: string, ouverteLe: Date, maintenant: Date): Promise<{ aCloturer: boolean; finGarde: string }> {
  const g = gardeA(ouverteLe, await heuresDe(idStructure));
  return { aCloturer: maintenant.getTime() >= g.fin.getTime(), finGarde: g.fin.toISOString() };
}
