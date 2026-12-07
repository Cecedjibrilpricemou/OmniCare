// La plateforme en chiffres (decision du 2026-12-07).
//
// L'administration de la plateforme ne lit aucun contenu medical : elle voit
// combien de personnes et de structures font vivre la plateforme. Rien que des
// nombres - aucune liste, aucun nom, aucune piece.
//
// - Une personne compte quand son compte est actif et n'a pas ete supprime.
// - Une structure compte une fois agreee : elle n'existe en base qu'apres la
//   validation de sa demande. Fermee ou supprimee, elle ne compte plus.
// - « En attente » : les demandes d'agrement et les candidatures de livreur
//   deposees, pas encore tranchees.
//
// Pour l'instant, l'administration regionale voit le pays entier ; sa region
// viendra avec les statistiques.
import { Role, StatutCandidatureLivreur, StatutDemandeAgrement, TypeStructure } from '../config/generated/client/client';
import type {
  ChiffrePlateformeView,
  ChiffresPlateformeView,
  PersonnesPlateforme,
  StructuresPlateforme,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { withCache } from '../utils/cache';

const PERSONNES: Record<PersonnesPlateforme, Role[]> = {
  patients: [Role.PATIENT],
  praticiens: [Role.MEDECIN, Role.SAGE_FEMME],
  soignants: [Role.INFIRMIER, Role.ASC, Role.ASC_SUPERVISOR],
  livreurs: [Role.LIVREUR],
  agentsAssurance: [Role.ASSUREUR],
};

const STRUCTURES: Record<StructuresPlateforme, TypeStructure[]> = {
  pharmacies: [TypeStructure.PHARMACIE],
  cliniques: [TypeStructure.CLINIQUE],
  hopitaux: [TypeStructure.CHU, TypeStructure.HOPITAL_REG, TypeStructure.HOPITAL_PREF],
  centres: [TypeStructure.CENTRE, TypeStructure.POSTE],
  laboratoires: [TypeStructure.LABORATOIRE],
  assurances: [TypeStructure.ASSURANCE],
};

const NON_TRANCHEES_AGREMENT = [StatutDemandeAgrement.RECUE, StatutDemandeAgrement.EN_ANALYSE];
const NON_TRANCHEES_LIVREUR = [StatutCandidatureLivreur.RECUE, StatutCandidatureLivreur.EN_ANALYSE];

/** Le 1er du mois en cours, a minuit UTC (l'heure de Conakry). */
export function debutDuMois(maintenant: Date): Date {
  return new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 1));
}

async function personne(roles: Role[], depuis: Date, enAttente: Promise<number> | null): Promise<ChiffrePlateformeView> {
  const actifs = { role: { in: roles }, estActif: true, supprimeLe: null };
  const [total, ceMois, attente] = await Promise.all([
    prisma.utilisateur.count({ where: actifs }),
    prisma.utilisateur.count({ where: { ...actifs, creeLe: { gte: depuis } } }),
    enAttente,
  ]);
  return { total, ceMois, enAttente: attente };
}

async function structure(types: TypeStructure[], depuis: Date): Promise<ChiffrePlateformeView> {
  const ouvertes = { type: { in: types }, estActive: true, supprimeeLe: null };
  const [total, ceMois, enAttente] = await Promise.all([
    prisma.structureSante.count({ where: ouvertes }),
    prisma.structureSante.count({ where: { ...ouvertes, creeLe: { gte: depuis } } }),
    prisma.demandeAgrement.count({ where: { type: { in: types }, statut: { in: NON_TRANCHEES_AGREMENT } } }),
  ]);
  return { total, ceMois, enAttente };
}

async function calculer(maintenant: Date): Promise<ChiffresPlateformeView> {
  const depuis = debutDuMois(maintenant);
  const candidaturesLivreur = prisma.candidatureLivreur.count({ where: { statut: { in: NON_TRANCHEES_LIVREUR } } });

  const clesPersonnes = Object.keys(PERSONNES) as PersonnesPlateforme[];
  const clesStructures = Object.keys(STRUCTURES) as StructuresPlateforme[];
  const [personnes, structures] = await Promise.all([
    Promise.all(clesPersonnes.map((c) => personne(PERSONNES[c], depuis, c === 'livreurs' ? candidaturesLivreur : null))),
    Promise.all(clesStructures.map((c) => structure(STRUCTURES[c], depuis))),
  ]);

  return {
    personnes: Object.fromEntries(clesPersonnes.map((c, i) => [c, personnes[i]])) as ChiffresPlateformeView['personnes'],
    structures: Object.fromEntries(clesStructures.map((c, i) => [c, structures[i]])) as ChiffresPlateformeView['structures'],
  };
}

/** Deux minutes de cache, comme le reste du tableau de bord. */
export function getChiffresPlateforme(maintenant = new Date()): Promise<ChiffresPlateformeView> {
  return withCache('analytics:plateforme', 120, () => calculer(maintenant));
}
