// Le palmares des ventes d'une officine (2026-11-28).
//
// Ce qui se vend le plus, ce qui rapporte le plus, ce qui se vend le moins, et
// ce qui dort en rayon - sur une semaine, un mois ou un trimestre, par famille
// et par rayon.
//
// **Ce qui compte comme vendu.** Les deux seuls gestes qui sortent un produit
// du rayon contre de l'argent :
//   - la vente au comptoir **payee** : une vente annulee n'a rien rapporte, et
//     son stock est revenu ;
//   - la delivrance d'une ordonnance (commandes comprises), hors refus.
// Chacun garde le prix reellement paye, fige au moment du geste : l'argent du
// palmares est celui qui est entre, pas un calcul au prix du jour.
//
// Le palmares ne montre que les produits du stock de l'officine : un produit
// retire du catalogue local n'y figure plus.
import { prisma } from '../config/prisma';
import type { CategorieProduit } from '../config/generated/client/client';
import { getPharmacienAvecStructure } from './pharmacien.service';
import type { LignePalmaresView, PalmaresVentesView } from '@baobaoheath/shared-types';

export const PERIODES_PALMARES = [7, 30, 90] as const;
export type PeriodePalmares = (typeof PERIODES_PALMARES)[number];

/** Combien de lignes par classement : dix, comme un palmares. */
export const TAILLE_CLASSEMENT = 10;
/** Les produits qui dorment : on montre les plus couteux, le total dit le reste. */
export const TAILLE_DORMANTS = 20;

const JOUR_MS = 24 * 60 * 60 * 1000;

export interface FiltrePalmares {
  jours: PeriodePalmares;
  categorie?: CategorieProduit;
  /** Un rayon, ou 'SANS' pour les produits qui n'en ont pas. */
  idRayon?: string;
}

type Ventes = Map<string, { quantite: number; montant: number }>;

function ajouter(ventes: Ventes, idMedicament: string, quantite: number, montant: number): void {
  const actuel = ventes.get(idMedicament) ?? { quantite: 0, montant: 0 };
  ventes.set(idMedicament, { quantite: actuel.quantite + quantite, montant: actuel.montant + montant });
}

/** Ce qui est sorti contre de l'argent depuis `depuis`, produit par produit. */
export async function ventesParProduit(idStructure: string, depuis: Date): Promise<Ventes> {
  const [comptoir, delivrances, rembourses] = await Promise.all([
    prisma.ligneVente.groupBy({
      by: ['idMedicament'],
      where: { vente: { idStructure, statut: 'PAYEE', creeLe: { gte: depuis } } },
      _sum: { quantite: true, montantGnf: true },
    }),
    prisma.acteDelivrance.groupBy({
      by: ['idMedicamentDelivre'],
      // Un refus est un acte a quantite nulle : il ne vend rien.
      where: { idStructure, acteLe: { gte: depuis }, quantite: { gt: 0 } },
      _sum: { quantite: true, montantGnf: true },
    }),
    // EF-08-07 : l'argent rendu sort du montant vendu, reparti sur les
    // produits de la vente au prorata de leur prix. Les boites, elles, sont
    // bien parties : la quantite ne change pas.
    prisma.remboursementVente.findMany({
      where: { vente: { idStructure, statut: 'PAYEE', creeLe: { gte: depuis } } },
      select: { montantGnf: true, vente: { select: { lignes: { select: { idMedicament: true, montantGnf: true } } } } },
    }),
  ]);
  const ventes: Ventes = new Map();
  for (const l of comptoir) ajouter(ventes, l.idMedicament, l._sum.quantite ?? 0, l._sum.montantGnf ?? 0);
  for (const l of delivrances) ajouter(ventes, l.idMedicamentDelivre, l._sum.quantite ?? 0, l._sum.montantGnf ?? 0);
  for (const r of rembourses) {
    const total = r.vente.lignes.reduce((somme, l) => somme + l.montantGnf, 0);
    if (total <= 0) continue;
    for (const l of r.vente.lignes) ajouter(ventes, l.idMedicament, 0, -Math.round((r.montantGnf * l.montantGnf) / total));
  }
  return ventes;
}

export async function palmaresVentes(
  pharmacienId: string,
  filtre: FiltrePalmares,
  maintenant = new Date(),
): Promise<PalmaresVentesView> {
  const pharmacien = await getPharmacienAvecStructure(pharmacienId);
  const idStructure = pharmacien.idStructure!;
  const depuis = new Date(maintenant.getTime() - filtre.jours * JOUR_MS);

  const [stocks, ventes] = await Promise.all([
    prisma.stock.findMany({
      where: {
        idStructure,
        medicament: { estActif: true, ...(filtre.categorie ? { categorie: filtre.categorie } : {}) },
        ...(filtre.idRayon === 'SANS' ? { idRayon: null } : filtre.idRayon ? { idRayon: filtre.idRayon } : {}),
      },
      select: {
        quantite: true,
        unite: true,
        margeGnf: true,
        rayon: { select: { nom: true } },
        medicament: {
          select: { id: true, libelle: true, categorie: true, forme: true, dosage: true, prixUnitaireGnf: true },
        },
      },
    }),
    ventesParProduit(idStructure, depuis),
  ]);

  const lignes: LignePalmaresView[] = stocks.map((s) => {
    const v = ventes.get(s.medicament.id);
    return {
      idMedicament: s.medicament.id,
      libelle: s.medicament.libelle,
      categorie: s.medicament.categorie,
      detail: [s.medicament.forme, s.medicament.dosage].filter(Boolean).join(' · ') || null,
      rayon: s.rayon?.nom ?? null,
      quantiteVendue: v?.quantite ?? 0,
      chiffreGnf: v?.montant ?? 0,
      quantiteEnStock: s.quantite,
      unite: s.unite,
      valeurStockGnf: Math.max(0, s.quantite) * (s.medicament.prixUnitaireGnf + (s.margeGnf ?? 0)),
    };
  });

  const parNom = (a: LignePalmaresView, b: LignePalmaresView) => a.libelle.localeCompare(b.libelle, 'fr');
  const vendus = lignes.filter((l) => l.quantiteVendue > 0);
  const dormants = lignes
    .filter((l) => l.quantiteVendue === 0 && l.quantiteEnStock > 0)
    .sort((a, b) => b.valeurStockGnf - a.valeurStockGnf || parNom(a, b));

  return {
    jours: filtre.jours,
    depuis: depuis.toISOString(),
    totaux: {
      chiffreGnf: vendus.reduce((s, l) => s + l.chiffreGnf, 0),
      quantiteVendue: vendus.reduce((s, l) => s + l.quantiteVendue, 0),
      produitsVendus: vendus.length,
      produitsSuivis: lignes.length,
    },
    plusVendus: [...vendus]
      .sort((a, b) => b.quantiteVendue - a.quantiteVendue || b.chiffreGnf - a.chiffreGnf || parNom(a, b))
      .slice(0, TAILLE_CLASSEMENT),
    plusRentables: [...vendus]
      .sort((a, b) => b.chiffreGnf - a.chiffreGnf || b.quantiteVendue - a.quantiteVendue || parNom(a, b))
      .slice(0, TAILLE_CLASSEMENT),
    // Les moins vendus parmi ceux qui se vendent : ceux qui ne se vendent pas
    // du tout sont « ce qui dort », une liste a part.
    moinsVendus: [...vendus]
      .sort((a, b) => a.quantiteVendue - b.quantiteVendue || a.chiffreGnf - b.chiffreGnf || parNom(a, b))
      .slice(0, TAILLE_CLASSEMENT),
    dormants: dormants.slice(0, TAILLE_DORMANTS),
    nombreDormants: dormants.length,
    valeurDormanteGnf: dormants.reduce((s, l) => s + l.valeurStockGnf, 0),
  };
}
