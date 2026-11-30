import { prisma } from '../config/prisma';

export interface PublicStats {
  patients: number;
  consultations: number;
  asc: number;
  structures: number;
}

/**
 * Les chiffres de la page d'accueil.
 *
 * **Seul ce qui existe encore sur la plateforme compte** (2026-11-30). Une
 * structure supprimee ou desactivee n'y est plus ; un compte supprime non
 * plus. Les compagnies d'assurance ne sont pas des structures de sante : elles
 * ont leur onglet, « Nos partenaires ».
 */
export async function getPublicStats(): Promise<PublicStats> {
  const compteVivant = { utilisateur: { supprimeLe: null } };
  const [patients, consultations, asc, structures] = await Promise.all([
    prisma.patientProfile.count({ where: compteVivant }),
    prisma.consultation.count({ where: { statut: 'TERMINEE' } }),
    prisma.ascProfile.count({ where: compteVivant }),
    prisma.structureSante.count({
      where: { estActive: true, supprimeeLe: null, type: { not: 'ASSURANCE' } },
    }),
  ]);
  return { patients, consultations, asc, structures };
}
