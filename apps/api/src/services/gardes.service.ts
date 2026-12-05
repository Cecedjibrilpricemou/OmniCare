// services/gardes.service.ts — les deux equipes d'une structure, jour et nuit
// (lot 8b des soins, 2026-12-04 ; pharmacies, 2026-12-05). Heure de Conakry,
// qui est UTC. La nuit va de son debut jusqu'au debut du jour suivant.
import { prisma } from '../config/prisma';
import type { EquipeSoins, EquipesSoinsView, GardeView } from '@baobaoheath/shared-types';

const HEURE_MS = 3_600_000;
const JOUR_MS = 24 * HEURE_MS;
const PAR_DEFAUT = { debutJour: 7, debutNuit: 19 } as const;
export type Heures = { debutJour: number; debutNuit: number };
export type Garde = { equipe: EquipeSoins; debut: Date; fin: Date };

/** La garde a un instant donne : le jour de debutJour a debutNuit, la nuit ensuite jusqu'au matin. */
export function gardeA(t: Date, h: Heures): Garde {
  const minuit = Math.floor(t.getTime() / JOUR_MS) * JOUR_MS;
  const jour = minuit + h.debutJour * HEURE_MS;
  const nuit = minuit + h.debutNuit * HEURE_MS;
  const x = t.getTime();
  if (x >= jour && x < nuit) return { equipe: 'JOUR', debut: new Date(jour), fin: new Date(nuit) };
  if (x >= nuit) return { equipe: 'NUIT', debut: new Date(nuit), fin: new Date(jour + JOUR_MS) };
  return { equipe: 'NUIT', debut: new Date(nuit - JOUR_MS), fin: new Date(jour) };
}

export function gardePrecedente(g: Garde, h: Heures): Garde {
  return gardeA(new Date(g.debut.getTime() - 1), h);
}

export const vueGarde = (g: Garde): GardeView => ({ equipe: g.equipe, debut: g.debut.toISOString(), fin: g.fin.toISOString() });

/** Les heures des equipes d'une structure (clinique ou pharmacie). */
export async function heuresDe(idStructure: string): Promise<Heures> {
  const r = await prisma.equipesSoins.findUnique({ where: { idStructure }, select: { debutJour: true, debutNuit: true } });
  return r ?? { ...PAR_DEFAUT };
}

export function vueEquipes(h: Heures, maintenant: Date): EquipesSoinsView {
  const actuelle = gardeA(maintenant, h);
  return { ...h, actuelle: vueGarde(actuelle), precedente: vueGarde(gardePrecedente(actuelle, h)) };
}
