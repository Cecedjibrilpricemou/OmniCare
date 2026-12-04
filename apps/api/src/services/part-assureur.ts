// L'argent des cliniques, lot 5a : la part de l'assureur sur une facture de
// visite (2026-12-03).
//
// **En Guinee, le taux de la carte vaut pour tout** (decision du
// 2026-12-03) : une carte a 80 % fait payer a l'assureur 80 % de chaque acte,
// quel qu'il soit. Seuls les actes que l'assureur a retires de ses contrats
// restent en entier a la charge du patient.
//
// Puis, dans l'ordre : la franchise (toujours au patient), ce qui reste du
// plafond annuel (partage avec la pharmacie), et jamais plus que le net de la
// facture : la remise profite au patient, pas a l'assureur.
import { prisma } from '../config/prisma';

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export interface ConditionsAssurance {
  tauxPourcent: number;
  franchiseGnf: number;
  /** Ce qui restait du plafond annuel quand la carte a ete appliquee ; null = pas de plafond. */
  plafondRestantGnf: number | null;
  /** Les categories d'actes retirees du contrat. */
  exclues: readonly string[];
  /**
   * Lot 7b (2026-12-05) : l'accord prealable de l'assureur pour les nuits
   * d'hospitalisation. Sans accord, elles sont a la charge du patient
   * (decision du 2026-12-04) ; avec un plafond, l'assureur n'en prend pas plus.
   */
  hospitalisation?: { accord: boolean; plafondGnf: number | null };
}

/** La categorie des lignes de nuits d'hospitalisation. */
export const CATEGORIE_HOSPITALISATION = 'HOSPITALISATION';

/** Les conditions d'hospitalisation d'une facture, d'apres l'accord note sur son sejour. */
export function conditionsHospitalisation(sejour: { accordAssureurNumero: string | null; accordAssureurPlafondGnf: number | null } | null | undefined): ConditionsAssurance['hospitalisation'] {
  return { accord: !!sejour?.accordAssureurNumero, plafondGnf: sejour?.accordAssureurPlafondGnf ?? null };
}

export interface PartAssureur {
  partGnf: number;
  /** Ce qui a reduit la part de l'assureur, en clair pour la caisse et le patient. */
  notes: string[];
}

const gnf = (n: number) => n.toLocaleString('fr-FR').replace(/ | /g, ' ');

/** Fonction pure : chaque regle se teste pour elle-meme. */
export function calculerPartAssureur(
  lignes: readonly { categorie: string; montantGnf: number }[],
  totalGnf: number,
  remiseGnf: number,
  c: ConditionsAssurance,
): PartAssureur {
  const notes: string[] = [];
  const exclues = new Set(c.exclues);
  const accordHospi = c.hospitalisation?.accord ?? false;
  let couvert = 0;
  let horsContrat = 0;
  let nuitsCouvertes = 0;
  let nuitsSansAccord = 0;
  for (const l of lignes) {
    if (exclues.has(l.categorie)) horsContrat += l.montantGnf;
    else if (l.categorie === CATEGORIE_HOSPITALISATION) {
      if (accordHospi) nuitsCouvertes += l.montantGnf; else nuitsSansAccord += l.montantGnf;
    } else couvert += l.montantGnf;
  }
  if (horsContrat > 0) notes.push(`${gnf(horsContrat)} GNF d actes retires du contrat : a la charge du patient`);
  if (nuitsSansAccord > 0) notes.push(`${gnf(nuitsSansAccord)} GNF de nuits sans accord prealable de l assureur : a la charge du patient`);

  let part = Math.floor((couvert * c.tauxPourcent) / 100);
  if (nuitsCouvertes > 0) {
    let partNuits = Math.floor((nuitsCouvertes * c.tauxPourcent) / 100);
    const plafond = c.hospitalisation?.plafondGnf;
    if (plafond !== null && plafond !== undefined && partNuits > plafond) {
      partNuits = plafond;
      notes.push(`Nuits : l assureur a accorde au plus ${gnf(plafond)} GNF`);
    }
    part += partNuits;
  }

  if (c.franchiseGnf > 0 && part > 0) {
    const franchise = Math.min(c.franchiseGnf, part);
    part -= franchise;
    notes.push(`Franchise de ${gnf(franchise)} GNF a la charge du patient`);
  }

  if (c.plafondRestantGnf !== null && part > c.plafondRestantGnf) {
    part = c.plafondRestantGnf;
    notes.push(c.plafondRestantGnf === 0
      ? 'Plafond annuel atteint : plus rien n est pris en charge'
      : `Plafond annuel : il restait ${gnf(c.plafondRestantGnf)} GNF de couverture`);
  }

  const net = Math.max(0, totalGnf - remiseGnf);
  if (part > net) {
    part = net;
    notes.push('Part de l assureur ramenee au montant net, remise deduite');
  }
  return { partGnf: Math.max(0, part), notes };
}

/** Ce que le patient doit encore : la part de l'assureur n'est pas a sa charge. */
export function resteAPayer(f: { totalGnf: number; remiseGnf: number; payeGnf: number; partAssureurGnf?: number }): number {
  return Math.max(0, f.totalGnf - f.remiseGnf - (f.partAssureurGnf ?? 0) - f.payeGnf);
}

/**
 * Recalcule la part de l'assureur apres un changement de la facture (un acte
 * ajoute ou annule, une remise), avec les conditions figees a l'application
 * de la carte. Sans carte, rien a faire.
 */
export async function recalculerPartAssureur(tx: Tx, idFacture: string): Promise<number> {
  const f = await tx.factureVisite.findUnique({
    where: { id: idFacture },
    select: {
      totalGnf: true, remiseGnf: true, partAssureurGnf: true, idAssureur: true,
      tauxAssurancePourcent: true, franchiseAssuranceGnf: true, plafondAssuranceRestantGnf: true,
      lignes: { where: { annuleeLe: null }, select: { categorie: true, montantGnf: true } },
      episode: { select: { sejour: { select: { accordAssureurNumero: true, accordAssureurPlafondGnf: true } } } },
    },
  });
  if (!f) return 0;
  if (!f.idAssureur || !f.tauxAssurancePourcent) {
    if (f.partAssureurGnf !== 0) await tx.factureVisite.update({ where: { id: idFacture }, data: { partAssureurGnf: 0 } });
    return 0;
  }
  const exclusions = await tx.exclusionActeAssureur.findMany({ where: { idAssureur: f.idAssureur }, select: { categorie: true } });
  const { partGnf } = calculerPartAssureur(f.lignes, f.totalGnf, f.remiseGnf, {
    tauxPourcent: f.tauxAssurancePourcent,
    franchiseGnf: f.franchiseAssuranceGnf,
    plafondRestantGnf: f.plafondAssuranceRestantGnf,
    exclues: exclusions.map((e) => e.categorie),
    hospitalisation: conditionsHospitalisation(f.episode?.sejour),
  });
  if (partGnf !== f.partAssureurGnf) await tx.factureVisite.update({ where: { id: idFacture }, data: { partAssureurGnf: partGnf } });
  return partGnf;
}
