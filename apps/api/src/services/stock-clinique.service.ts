// services/stock-clinique.service.ts — le stock de la clinique (lot 9a,
// 2026-12-04).
//
// Les memes tables que la pharmacie : une fiche par medicament, des lots
// (numero, peremption, prix d'achat), un journal des mouvements en ajout seul.
// L'administrateur le gere, ou un metier de l'accueil ou de la caisse qui en a
// recu la delegation. Le prix de vente est celui de la clinique ; vide, le prix
// national de reference. La sortie a chaque soin donne viendra au lot 9b.
import { Prisma } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type {
  LotCliniqueView,
  ProduitCatalogueView,
  ReceptionStockDto,
  ReglerStockDto,
  StockCliniqueView,
} from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estStructureHospitaliere } from '../utils/officine.util';
import { structureGeree } from './gestion-deleguee';
import { enregistrerMouvementStock } from './mouvement-stock.service';

const JOUR_MS = 86_400_000;
/** Un lot qui se perime dans ce delai est signale. */
const BIENTOT_JOURS = 30;

async function cliniqueDe(user: JwtPayload): Promise<string> {
  const { idStructure, type } = await structureGeree(user.userId, 'GESTION_STOCK');
  if (!estStructureHospitaliere(type)) throw new ForbiddenError('Le stock interne est celui d un etablissement de soins');
  return idStructure;
}

const SELECTION = {
  id: true, idMedicament: true, unite: true, quantite: true, seuilAlerte: true, prixVenteGnf: true,
  medicament: { select: { libelle: true, nomCommercial: true, dci: true, dosage: true, forme: true, prixUnitaireGnf: true } },
  lots: {
    where: { quantite: { gt: 0 } },
    orderBy: [{ datePeremption: { sort: 'asc' as const, nulls: 'last' as const } }, { creeLe: 'asc' as const }],
    select: { id: true, numeroLot: true, quantite: true, datePeremption: true, prixAchatGnf: true },
  },
} satisfies Prisma.StockSelect;

type Fiche = {
  id: string; idMedicament: string; unite: string; quantite: number; seuilAlerte: number; prixVenteGnf: number | null;
  medicament: { libelle: string | null; nomCommercial: string | null; dci: string | null; dosage: string | null; forme: string | null; prixUnitaireGnf: number };
  lots: { id: string; numeroLot: string | null; quantite: number; datePeremption: Date | null; prixAchatGnf: number }[];
};

const nomDe = (m: Fiche['medicament']) => m.libelle ?? m.nomCommercial ?? m.dci ?? '';

export function vueFiche(f: Fiche, maintenant = new Date()): StockCliniqueView {
  const bientot = maintenant.getTime() + BIENTOT_JOURS * JOUR_MS;
  const lots: LotCliniqueView[] = f.lots.map((l) => {
    const t = l.datePeremption?.getTime();
    return {
      id: l.id, numeroLot: l.numeroLot, quantite: l.quantite, prixAchatGnf: l.prixAchatGnf,
      datePeremption: l.datePeremption?.toISOString() ?? null,
      perime: t !== undefined && t <= maintenant.getTime(),
      bientot: t !== undefined && t > maintenant.getTime() && t <= bientot,
    };
  });
  return {
    id: f.id, idMedicament: f.idMedicament, libelle: nomDe(f.medicament), dosage: f.medicament.dosage, forme: f.medicament.forme,
    unite: f.unite, quantite: f.quantite, seuilAlerte: f.seuilAlerte,
    prixVenteGnf: f.prixVenteGnf, prixReferenceGnf: f.medicament.prixUnitaireGnf,
    alerte: f.quantite <= 0 ? 'RUPTURE' : f.quantite <= f.seuilAlerte ? 'SOUS_SEUIL' : null,
    alertePeremption: lots.some((l) => l.perime) ? 'PERIME' : lots.some((l) => l.bientot) ? 'BIENTOT' : null,
    lots,
  };
}

/** Les fiches de la clinique : les alertes d'abord, puis par nom. */
export async function lister(user: JwtPayload): Promise<StockCliniqueView[]> {
  const idStructure = await cliniqueDe(user);
  const fiches = await prisma.stock.findMany({ where: { idStructure }, select: SELECTION, take: 1000 });
  const maintenant = new Date();
  const poids = (v: StockCliniqueView) => (v.alerte === 'RUPTURE' ? 4 : 0) + (v.alertePeremption === 'PERIME' ? 3 : 0) + (v.alerte ? 2 : 0) + (v.alertePeremption ? 1 : 0);
  return fiches.map((f) => vueFiche(f as Fiche, maintenant)).sort((a, b) => poids(b) - poids(a) || a.libelle.localeCompare(b.libelle, 'fr'));
}

/** Le catalogue national (et les produits propres a la clinique), pour une reception. */
export async function chercherCatalogue(user: JwtPayload, q: string): Promise<ProduitCatalogueView[]> {
  const idStructure = await cliniqueDe(user);
  const terme = q.trim();
  if (terme.length < 2) return [];
  const produits = await prisma.medicament.findMany({
    where: {
      estActif: true, categorie: 'MEDICAMENT', OR: [{ idStructure: null }, { idStructure }],
      AND: [{ OR: [
        { libelle: { contains: terme, mode: 'insensitive' } },
        { dci: { contains: terme, mode: 'insensitive' } },
        { nomCommercial: { contains: terme, mode: 'insensitive' } },
      ] }],
    },
    select: { id: true, libelle: true, nomCommercial: true, dci: true, dosage: true, forme: true, prixUnitaireGnf: true },
    orderBy: { libelle: 'asc' },
    take: 30,
  });
  return produits.map((m) => ({ id: m.id, libelle: nomDe(m), dosage: m.dosage, forme: m.forme, prixReferenceGnf: m.prixUnitaireGnf }));
}

/** Une reception : un lot de plus, la fiche creee au besoin, le mouvement au journal. */
export async function recevoir(user: JwtPayload, dto: ReceptionStockDto): Promise<StockCliniqueView> {
  const idStructure = await cliniqueDe(user);
  if (!Number.isInteger(dto.quantite) || dto.quantite <= 0) throw new ValidationError('Quantite invalide');
  const maintenant = new Date();
  let peremption: Date | null = null;
  if (dto.datePeremption) {
    peremption = new Date(dto.datePeremption);
    if (Number.isNaN(peremption.getTime())) throw new ValidationError('Date de peremption invalide');
    if (peremption <= maintenant) throw new ValidationError('Un lot deja perime ne peut pas entrer en stock');
  }
  const produit = await prisma.medicament.findFirst({
    where: { id: dto.idMedicament, estActif: true, categorie: 'MEDICAMENT', OR: [{ idStructure: null }, { idStructure }] },
    select: { id: true },
  });
  if (!produit) throw new NotFoundError('Medicament inconnu du catalogue');

  const idStock = await prisma.$transaction(async (tx) => {
    const stock = await tx.stock.upsert({
      where: { idStructure_idMedicament: { idStructure, idMedicament: produit.id } },
      update: { quantite: { increment: dto.quantite } },
      create: { idStructure, idMedicament: produit.id, quantite: dto.quantite, unite: dto.unite?.trim() || 'unite' },
    });
    const lot = await tx.lotStock.create({
      data: {
        idStock: stock.id, numeroLot: dto.numeroLot?.trim() || null, quantite: dto.quantite, quantiteRecue: dto.quantite,
        datePeremption: peremption, prixAchatGnf: dto.prixAchatGnf ?? 0,
      },
    });
    await enregistrerMouvementStock(tx, {
      type: 'ENTREE', quantite: dto.quantite, reference: lot.id, motif: 'Reception de la clinique',
      idStructure, idMedicament: produit.id, idStock: stock.id, idLot: lot.id, idUtilisateur: user.userId,
    });
    return stock.id;
  });
  return ficheDe(idStructure, idStock);
}

/** Le seuil d'alerte et le prix de vente d'une fiche. */
export async function regler(user: JwtPayload, idStock: string, dto: ReglerStockDto): Promise<StockCliniqueView> {
  const idStructure = await cliniqueDe(user);
  const data: { seuilAlerte?: number; prixVenteGnf?: number | null } = {};
  if (dto.seuilAlerte !== undefined) data.seuilAlerte = dto.seuilAlerte;
  if (dto.prixVenteGnf !== undefined) data.prixVenteGnf = dto.prixVenteGnf;
  const r = await prisma.stock.updateMany({ where: { id: idStock, idStructure }, data });
  if (r.count === 0) throw new NotFoundError('Fiche de stock introuvable');
  return ficheDe(idStructure, idStock);
}

async function ficheDe(idStructure: string, idStock: string): Promise<StockCliniqueView> {
  const f = await prisma.stock.findFirst({ where: { id: idStock, idStructure }, select: SELECTION });
  if (!f) throw new NotFoundError('Fiche de stock introuvable');
  return vueFiche(f as Fiche);
}
