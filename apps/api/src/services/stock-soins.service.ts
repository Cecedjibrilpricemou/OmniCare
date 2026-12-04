// services/stock-soins.service.ts — le stock au lit du patient (les cliniques,
// lot 9b, 2026-12-04).
//
// Une prise « faite » d'un medicament de la clinique :
//   - sort du stock, le lot qui se perime le plus tot d'abord ;
//   - s'ajoute a la facture de la visite, au prix de la clinique (ou au prix
//     national) ; l'assurance suit le taux de la carte.
// Le stock ne bloque jamais un soin : sans stock, la prise est notee et
// facturee, et la sortie reste « a regulariser » jusqu'au retour du stock.
// Une ligne de facture annulee (erreur) remet la quantite en stock.
import { prisma } from '../config/prisma';
import type { ARegulariserView } from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/app-error';
import { estStructureHospitaliere } from '../utils/officine.util';
import { consommerLots } from './approvisionnement.service';
import { factureDe, recalculer } from './facture-visite.service';
import { structureGeree } from './gestion-deleguee';
import { enregistrerMouvementStock } from './mouvement-stock.service';

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

type Sortie = { idStructure: string; idMedicament: string; quantite: number; reference: string; motif: string; idUtilisateur: string; maintenant: Date };

/** Sort la quantite des lots non perimes ; faux si le stock ne suffit pas (rien n'est alors touche). */
export async function sortirDuStock(tx: Tx, s: Sortie): Promise<boolean> {
  const stock = await tx.stock.findUnique({
    where: { idStructure_idMedicament: { idStructure: s.idStructure, idMedicament: s.idMedicament } },
    select: { id: true, quantite: true },
  });
  if (!stock || stock.quantite < s.quantite) return false;
  const dispo = await tx.lotStock.aggregate({
    where: { idStock: stock.id, quantite: { gt: 0 }, OR: [{ datePeremption: null }, { datePeremption: { gt: s.maintenant } }] },
    _sum: { quantite: true },
  });
  if ((dispo._sum.quantite ?? 0) < s.quantite) return false;
  const sorties = await consommerLots(tx, stock.id, s.quantite, s.maintenant);
  const r = await tx.stock.updateMany({ where: { id: stock.id, quantite: { gte: s.quantite } }, data: { quantite: { decrement: s.quantite } } });
  if (r.count === 0) throw new ConflictError('Le stock a change pendant la prise : reessayez');
  for (const x of sorties) {
    await enregistrerMouvementStock(tx, {
      type: 'SORTIE', quantite: -x.quantite, reference: s.reference, motif: s.motif,
      idStructure: s.idStructure, idMedicament: s.idMedicament, idStock: stock.id, idLot: x.idLot, idUtilisateur: s.idUtilisateur,
    });
  }
  return true;
}

type Prise = {
  idAdministration: string;
  ligne: { libelle: string; idMedicament: string; quantiteParPrise: number };
  sejour: { idEpisode: string; idStructure: string; idPatient: string };
  idUtilisateur: string;
  maintenant: Date;
};

/** A la prise « faite » : sortie du stock et ligne de facture, dans la transaction du soin. */
export async function consommerALaPrise(tx: Tx, p: Prise): Promise<void> {
  const { idStructure, idEpisode, idPatient } = p.sejour;
  const quantite = p.ligne.quantiteParPrise;
  const sortieFaite = await sortirDuStock(tx, {
    idStructure, idMedicament: p.ligne.idMedicament, quantite, reference: p.idAdministration,
    motif: 'Soin donne', idUtilisateur: p.idUtilisateur, maintenant: p.maintenant,
  });

  // Le prix : celui de la clinique, sinon le prix national de reference.
  const [stock, medicament] = await Promise.all([
    tx.stock.findUnique({ where: { idStructure_idMedicament: { idStructure, idMedicament: p.ligne.idMedicament } }, select: { prixVenteGnf: true } }),
    tx.medicament.findUnique({ where: { id: p.ligne.idMedicament }, select: { prixUnitaireGnf: true } }),
  ]);
  const prix = stock?.prixVenteGnf ?? medicament?.prixUnitaireGnf ?? 0;

  // Une facture close ne bloque pas le soin : la prise reste notee, sans ligne.
  let idFacture: string | null = null;
  try {
    idFacture = await factureDe(tx, { id: idEpisode, idStructure, idPatient });
  } catch (e) {
    if (!(e instanceof ConflictError)) throw e;
  }
  let idLigneFacture: string | null = null;
  if (idFacture) {
    const ligne = await tx.ligneFactureVisite.create({
      data: {
        idFacture, source: 'MEDICAMENT', libelle: p.ligne.libelle.slice(0, 300), categorie: 'MEDICAMENT',
        prixUnitaireGnf: prix, quantite, montantGnf: prix * quantite, idAjoutePar: p.idUtilisateur,
      },
      select: { id: true },
    });
    idLigneFacture = ligne.id;
    await recalculer(tx, idFacture);
  }
  await tx.consommationSoin.create({
    data: { idAdministration: p.idAdministration, idStructure, idMedicament: p.ligne.idMedicament, quantite, sortieFaite, idLigneFacture },
  });
}

/** Une ligne de medicament annulee sur la facture : ce qui etait sorti revient en stock. */
export async function retourAuStock(tx: Tx, idLigneFacture: string, idUtilisateur: string): Promise<void> {
  const c = await tx.consommationSoin.findUnique({
    where: { idLigneFacture },
    select: { idAdministration: true, idStructure: true, idMedicament: true },
  });
  if (!c) return;
  const sorties = await tx.mouvementStock.findMany({
    where: { reference: c.idAdministration, type: 'SORTIE', idStructure: c.idStructure },
    select: { quantite: true, idLot: true, idStock: true },
  });
  for (const s of sorties) {
    if (!s.idLot || !s.idStock) continue;
    const q = Math.abs(s.quantite);
    await tx.lotStock.update({ where: { id: s.idLot }, data: { quantite: { increment: q } } });
    await tx.stock.update({ where: { id: s.idStock }, data: { quantite: { increment: q } } });
    await enregistrerMouvementStock(tx, {
      type: 'ENTREE', quantite: q, reference: c.idAdministration, motif: 'Retour : prise annulee sur la facture',
      idStructure: c.idStructure, idMedicament: c.idMedicament, idStock: s.idStock, idLot: s.idLot, idUtilisateur,
    });
  }
}

// ── A regulariser : les prises donnees sans stock ───────────────────────

async function cliniqueDe(user: JwtPayload): Promise<string> {
  const { idStructure, type } = await structureGeree(user.userId, 'GESTION_STOCK');
  if (!estStructureHospitaliere(type)) throw new ForbiddenError('Le stock interne est celui d un etablissement de soins');
  return idStructure;
}

const A_REGULARISER = (idStructure: string) => ({
  idStructure, sortieFaite: false, regularisation: null,
  OR: [{ idLigneFacture: null }, { ligneFacture: { annuleeLe: null } }],
});

export async function aRegulariser(user: JwtPayload): Promise<ARegulariserView[]> {
  const idStructure = await cliniqueDe(user);
  const liste = await prisma.consommationSoin.findMany({
    where: A_REGULARISER(idStructure),
    orderBy: { creeLe: 'asc' },
    take: 300,
    select: {
      id: true, quantite: true, creeLe: true, idMedicament: true,
      administration: { select: { ligne: { select: { libelle: true, sejour: { select: { numero: true } } } } } },
    },
  });
  const ids = [...new Set(liste.map((c) => c.idMedicament))];
  const stocks = ids.length
    ? await prisma.stock.findMany({ where: { idStructure, idMedicament: { in: ids } }, select: { idMedicament: true, quantite: true } })
    : [];
  const enStock = new Map(stocks.map((s) => [s.idMedicament, s.quantite]));
  return liste.map((c) => ({
    id: c.id, libelle: c.administration.ligne.libelle, quantite: c.quantite, donneLe: c.creeLe.toISOString(),
    hospitalisation: c.administration.ligne.sejour.numero, enStock: enStock.get(c.idMedicament) ?? 0,
  }));
}

/** Le stock est revenu : la sortie se fait maintenant, une seule fois. */
export async function regulariser(user: JwtPayload, idConsommation: string): Promise<ARegulariserView[]> {
  const idStructure = await cliniqueDe(user);
  const c = await prisma.consommationSoin.findFirst({
    where: { id: idConsommation, ...A_REGULARISER(idStructure) },
    select: { id: true, idAdministration: true, idMedicament: true, quantite: true },
  });
  if (!c) throw new NotFoundError('Rien a regulariser pour cette prise');
  await prisma.$transaction(async (tx) => {
    const ok = await sortirDuStock(tx, {
      idStructure, idMedicament: c.idMedicament, quantite: c.quantite, reference: c.idAdministration,
      motif: 'Regularisation d un soin donne sans stock', idUtilisateur: user.userId, maintenant: new Date(),
    });
    if (!ok) throw new ConflictError('Le stock ne suffit toujours pas : enregistrez d abord une reception');
    await tx.regularisationSoin.create({ data: { idConsommation: c.id, idUtilisateur: user.userId } });
  });
  return aRegulariser(user);
}
