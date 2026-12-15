// services/activite-pharmacies.service.ts — l'activite d'une pharmacie
// rattachee, vue par l'administrateur de sa clinique (2026-12-05).
//
// Lecture seule, des totaux seulement :
//   - le chiffre d'affaires de la periode (jour, mois, annee), net des
//     annulations et des remboursements, par mode de paiement et par equipe ;
//   - le personnel : nom, poste, equipe, compte actif ou non — ni telephone,
//     ni adresse ;
//   - le nombre de produits en rupture et de lots bientot perimes.
// Jamais le detail d'une vente, ni les ordonnances, ni les clients. Y ont
// acces l'administrateur de la clinique a qui la pharmacie est rattachee, et
// le metier de cette clinique qui a recu la delegation Finances (2026-12-13).
// Chaque consultation va au journal d'audit.
import { Role, StatutVente, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { seuilsDe } from './seuils-stock-lecture';
import type { ActivitePharmacieView, PeriodeFinances, PharmacieRattacheeView } from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { NotFoundError } from '../utils/app-error';
import { bornes } from './caisse.service';
import { chiffreParEquipe } from './chiffre-equipes.service';
import { structureGeree } from './gestion-deleguee';

const JOUR_MS = 86_400_000;

/** Les pharmacies rattachees a la clinique de l'appelant : l'administrateur, ou la delegation Finances. */
export async function pharmaciesSuivies(user: JwtPayload): Promise<PharmacieRattacheeView[]> {
  const { idStructure } = await structureGeree(user.userId, 'GESTION_FINANCES');
  return prisma.structureSante.findMany({
    where: { idStructureParente: idStructure, type: TypeStructure.PHARMACIE },
    select: { id: true, nom: true },
    orderBy: { nom: 'asc' },
  });
}

/** La pharmacie, si elle est rattachee a la clinique de l'appelant ; sinon introuvable. */
async function pharmacieSuivie(user: JwtPayload, idPharmacie: string): Promise<{ idStructure: string; delegue: boolean }> {
  const clinique = await structureGeree(user.userId, 'GESTION_FINANCES');
  const p = await prisma.structureSante.findFirst({
    where: { id: idPharmacie, idStructureParente: clinique.idStructure, type: TypeStructure.PHARMACIE },
    select: { id: true },
  });
  if (!p) throw new NotFoundError('Pharmacie introuvable');
  return { idStructure: p.id, delegue: clinique.delegue };
}

export async function activitePharmacieClinique(
  user: JwtPayload,
  idPharmacie: string,
  periode: PeriodeFinances,
  maintenant = new Date(),
): Promise<ActivitePharmacieView> {
  const { idStructure, delegue } = await pharmacieSuivie(user, idPharmacie);
  const { debut, fin } = bornes(periode, undefined, maintenant);
  // Des totaux, mais l'argent d'une autre equipe : chaque lecture laisse une trace.
  await prisma.journalAudit.create({
    data: {
      action: 'ACTIVITE_PHARMACIE_CONSULTEE', ressource: 'pharmacie', idRessource: idStructure, idUtilisateur: user.userId,
      metadonnees: { periode, delegue },
    },
  });
  const creeLe = { gte: debut, lt: fin };
  // Lot B des parametres : le delai de peremption choisi par son titulaire.
  const { delaiPeremptionJours } = await seuilsDe(idStructure);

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
        datePeremption: { not: null, lte: new Date(maintenant.getTime() + delaiPeremptionJours * JOUR_MS) },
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
