// services/activite-pharmacies.service.ts — l'activite d'une pharmacie
// rattachee, vue par l'administrateur de sa clinique (2026-12-05).
//
// Lecture seule, des totaux seulement :
//   - le chiffre d'affaires de la periode (jour, mois, annee), net des
//     annulations et des remboursements, par mode de paiement et par equipe ;
//   - le personnel : nom, poste, equipe, compte actif ou non — ni telephone,
//     ni adresse ;
//   - le nombre de produits en rupture et de lots bientot perimes.
// Jamais le detail d'une vente, ni les ordonnances, ni les clients. Seul
// l'administrateur de la clinique a qui la pharmacie est rattachee y a acces.
import { Role, StatutVente } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type { ActivitePharmacieView } from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { bornes } from './caisse.service';
import { chiffreParEquipe } from './chiffre-equipes.service';
import { pharmacieDeLaClinique } from './equipes-officine.service';

const PEREMPTION_ALERTE_JOURS = Number(process.env.STOCK_PEREMPTION_ALERTE_JOURS ?? 90);
const JOUR_MS = 86_400_000;

export async function activitePharmacieClinique(
  user: JwtPayload,
  idPharmacie: string,
  periode: 'JOUR' | 'MOIS' | 'ANNEE',
  maintenant = new Date(),
): Promise<ActivitePharmacieView> {
  const idStructure = await pharmacieDeLaClinique(user, idPharmacie);
  const { debut, fin } = bornes(periode, undefined, maintenant);
  const creeLe = { gte: debut, lt: fin };

  const [pharmacie, ventes, rendus, parEquipe, personnel, nombreRuptures, lotsAPerimer] = await Promise.all([
    prisma.structureSante.findUniqueOrThrow({ where: { id: idStructure }, select: { id: true, nom: true } }),
    prisma.venteComptoir.groupBy({
      by: ['statut', 'modePaiement'],
      where: { idStructure, creeLe, statut: { in: [StatutVente.PAYEE, StatutVente.ANNULEE] } },
      _sum: { montantNetGnf: true, montantPatientGnf: true },
      _count: true,
    }),
    // Un remboursement compte le jour ou il est fait (EF-08-07).
    prisma.remboursementVente.groupBy({
      by: ['modePaiement'],
      where: { idStructure, creeLe },
      _sum: { montantGnf: true },
    }),
    chiffreParEquipe(idStructure, debut, fin),
    prisma.utilisateur.findMany({
      where: { idStructure, role: Role.PHARMACIEN, supprimeLe: null },
      select: {
        id: true, prenom: true, nom: true, estActif: true,
        pharmacienProfile: { select: { roleOfficine: true, equipe: true } },
      },
      orderBy: [{ estActif: 'desc' }, { nom: 'asc' }],
    }),
    prisma.stock.count({ where: { idStructure, quantite: { lte: prisma.stock.fields.seuilAlerte } } }),
    prisma.lotStock.count({
      where: {
        quantite: { gt: 0 },
        datePeremption: { not: null, lte: new Date(maintenant.getTime() + PEREMPTION_ALERTE_JOURS * JOUR_MS) },
        stock: { idStructure },
      },
    }),
  ]);

  const rendu = (mode?: string) => rendus
    .filter((g) => !mode || g.modePaiement === mode)
    .reduce((total, g) => total + (g._sum.montantGnf ?? 0), 0);
  const payees = ventes.filter((g) => g.statut === StatutVente.PAYEE);

  return {
    pharmacie,
    periode,
    dateDebut: debut.toISOString(),
    dateFin: new Date(fin.getTime() - 1).toISOString(),
    chiffreAffairesGnf: payees.reduce((t, g) => t + (g._sum.montantNetGnf ?? 0), 0) - rendu(),
    montantRembourseGnf: rendu(),
    nombreVentesPayees: payees.reduce((t, g) => t + g._count, 0),
    nombreVentesAnnulees: ventes.filter((g) => g.statut === StatutVente.ANNULEE).reduce((t, g) => t + g._count, 0),
    encaissementsParMode: payees.map((g) => ({
      modePaiement: g.modePaiement,
      montantGnf: (g._sum.montantPatientGnf ?? 0) - rendu(g.modePaiement),
      nombre: g._count,
    })),
    parEquipe,
    personnel: personnel.map((p) => ({
      id: p.id,
      prenom: p.prenom,
      nom: p.nom,
      estActif: p.estActif,
      roleOfficine: p.pharmacienProfile?.roleOfficine ?? null,
      equipe: p.pharmacienProfile?.equipe ?? null,
    })),
    nombreRuptures,
    lotsAPerimer,
  };
}
