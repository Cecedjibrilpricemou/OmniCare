// La pharmacie alternative (EF-07-06, 2026-11-29).
//
// Une commande finit « sans pharmacie » quand aucune partenaire du quartier,
// des communes voisines puis de la prefecture n'a tout. Jusqu'ici, le patient
// lisait seulement que l'ordonnance restait valable « ailleurs ». On lui dit
// ou : la plateforme connait le stock declare de chaque officine inscrite,
// partenaire ou non, dans sa zone ou au-dela.
//
//   1. Les officines qui ont **tout** ce qui reste a servir, les plus proches
//      d'abord (meme quartier, meme commune, meme prefecture, puis le pays) ;
//   2. a defaut, des **paires** d'officines qui, a deux, ont tout.
//
// Choix du proprietaire : le patient s'y rend avec son ordonnance, que le
// pharmacien verifie comme d'habitude. Rien n'est envoye a ces officines.
// Le stock declare peut avoir change dans l'heure : l'ecran conseille
// d'appeler avant de se deplacer.
import { StatutCommande } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, NotFoundError } from '../utils/app-error';
import { etatOuverture, horairesDepuisLaBase } from '../utils/horaires';
import { avecGarde, gardesEnCours } from './gardes-pharmacie.service';
import { filtreStructuresOfficinales } from '../utils/officine.util';
import type {
  PharmacieAlternativeView,
  PharmaciesAlternativesView,
  ProximiteAlternative,
} from '@baobaoheath/shared-types';

/** Trois officines completes suffisent pour choisir ; au-dela, c'est du bruit. */
export const MAX_COMPLETES = 3;
export const MAX_PAIRES = 2;
/** Les paires se cherchent parmi les officines les plus proches seulement. */
const CANDIDATES_PAIRES = 40;

const RANG: Readonly<Record<ProximiteAlternative, number>> = { QUARTIER: 0, COMMUNE: 1, PREFECTURE: 2, PAYS: 3 };

function egal(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = (a ?? '').trim().toLowerCase();
  return x !== '' && x === (b ?? '').trim().toLowerCase();
}

/** La proximite d'une officine avec le lieu de recherche du patient. */
export function proximite(
  officine: { prefecture: string; commune: string | null; quartier: string | null },
  lieu: { prefecture: string | null; commune: string | null; quartier: string | null },
): ProximiteAlternative {
  if (!egal(officine.prefecture, lieu.prefecture)) return 'PAYS';
  if (!egal(officine.commune, lieu.commune)) return 'PREFECTURE';
  return egal(officine.quartier, lieu.quartier) ? 'QUARTIER' : 'COMMUNE';
}

/** Ce qu'il faut a l'appelant pour voir les alternatives : le patient, ou son prescripteur. */
async function commandeLisible(user: JwtPayload, idCommande: string) {
  const commande = await prisma.commande.findUnique({
    where: { id: idCommande },
    select: {
      statut: true,
      prefectureRecherche: true, communeRecherche: true, quartierRecherche: true,
      reponses: { select: { idStructure: true, aTousLesProduits: true } },
      ordonnance: {
        select: {
          signePar: true,
          consultation: { select: { idMedecinValideur: true, patient: { select: { idUtilisateur: true } } } },
          lignes: { where: { statut: 'EN_ATTENTE' }, select: { idMedicament: true, medicament: { select: { libelle: true } } } },
        },
      },
    },
  });
  if (!commande) throw new NotFoundError('Commande non trouvee');
  const o = commande.ordonnance;
  const autorise = o.consultation.patient.idUtilisateur === user.userId
    || o.signePar === user.userId
    || o.consultation.idMedecinValideur === user.userId;
  if (!autorise) throw new ForbiddenError('Cette commande ne vous concerne pas');
  return commande;
}

export async function pharmaciesAlternatives(user: JwtPayload, idCommande: string): Promise<PharmaciesAlternativesView> {
  const commande = await commandeLisible(user, idCommande);
  const vide: PharmaciesAlternativesView = { produits: [], completes: [], paires: [] };
  // Seulement quand la recherche a echoue : tant qu'une officine sert la
  // commande, il n'y a pas d'alternative a chercher.
  if (commande.statut !== StatutCommande.SANS_PHARMACIE) return vide;

  // Un meme produit peut figurer sur deux lignes : on le cherche une fois.
  const produits = [...new Map(commande.ordonnance.lignes.map((l) => [l.idMedicament, l.medicament.libelle])).entries()]
    .map(([id, libelle]) => ({ id, libelle }));
  if (produits.length === 0) return vide;
  const ids = produits.map((p) => p.id);

  const stocks = await prisma.stock.findMany({
    where: {
      idMedicament: { in: ids },
      quantite: { gt: 0 },
      structure: { ...filtreStructuresOfficinales(), estActive: true },
    },
    select: {
      idMedicament: true,
      structure: { select: { id: true, nom: true, prefecture: true, commune: true, quartier: true, telephone: true, horaires: true } },
    },
  });

  const lieu = { prefecture: commande.prefectureRecherche, commune: commande.communeRecherche, quartier: commande.quartierRecherche };
  // Une partenaire qui a repondu « je n'ai pas tout » a dit ce qu'elle a :
  // son stock declare n'y change rien. On ne la propose pas comme complete.
  const refus = new Set(commande.reponses.filter((r) => !r.aTousLesProduits).map((r) => r.idStructure));

  type Officine = NonNullable<(typeof stocks)[number]['structure']>;
  const parOfficine = new Map<string, { officine: Officine; produits: Set<string> }>();
  for (const s of stocks) {
    if (!s.structure) continue;
    const e = parOfficine.get(s.structure.id) ?? { officine: s.structure, produits: new Set<string>() };
    e.produits.add(s.idMedicament);
    parOfficine.set(s.structure.id, e);
  }

  // A2 : une officine de garde passe devant, la nuit et le week-end. Elle seule
  // est sure d'ouvrir sa porte quand les autres sont fermees.
  const gardes = await gardesEnCours([...parOfficine.keys()]);
  const vue = (e: { officine: Officine; produits: Set<string> }): PharmacieAlternativeView => ({
    id: e.officine.id,
    nom: e.officine.nom,
    prefecture: e.officine.prefecture,
    commune: e.officine.commune,
    quartier: e.officine.quartier,
    telephone: e.officine.telephone,
    ouverture: avecGarde(etatOuverture(horairesDepuisLaBase(e.officine.horaires)), gardes.get(e.officine.id)),
    proximite: proximite(e.officine, lieu),
    produits: produits.filter((p) => e.produits.has(p.id)).map((p) => p.libelle),
  });
  const deGarde = (v: PharmacieAlternativeView) => (v.ouverture.garde ? 0 : 1);
  const parProximite = (a: PharmacieAlternativeView, b: PharmacieAlternativeView) =>
    deGarde(a) - deGarde(b) || RANG[a.proximite] - RANG[b.proximite] || a.nom.localeCompare(b.nom, 'fr');

  const toutes = [...parOfficine.values()];
  const completes = toutes
    .filter((e) => e.produits.size === ids.length && !refus.has(e.officine.id))
    .map(vue)
    .sort(parProximite)
    .slice(0, MAX_COMPLETES);
  if (completes.length > 0 || ids.length < 2) return { produits, completes, paires: [] };

  // Aucune n'a tout : deux officines qui, a elles deux, ont tout. On les
  // cherche parmi les plus proches, et la paire la plus proche gagne.
  const candidates = toutes.map((e) => ({ e, v: vue(e) })).sort((a, b) => parProximite(a.v, b.v)).slice(0, CANDIDATES_PAIRES);
  const paires: { pharmacies: [PharmacieAlternativeView, PharmacieAlternativeView]; rang: number }[] = [];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i]!, b = candidates[j]!;
      if (ids.every((id) => a.e.produits.has(id) || b.e.produits.has(id))) {
        paires.push({ pharmacies: [a.v, b.v], rang: RANG[a.v.proximite] + RANG[b.v.proximite] });
      }
    }
  }
  paires.sort((x, y) => x.rang - y.rang);
  return { produits, completes: [], paires: paires.slice(0, MAX_PAIRES).map(({ pharmacies }) => ({ pharmacies })) };
}
