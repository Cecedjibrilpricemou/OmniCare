// services/inventaire.service.ts — PH2 (2026-12-26) : l'inventaire de l'officine.
//
// Une feuille de comptage : toute l'officine, un rayon ou une categorie. Les
// quantites des lots sont **figees a l'ouverture** et la vente continue. On
// saisit le compte ; chaque ecart demande un motif. Le titulaire valide :
// chaque ecart s'applique au lot **par difference** (compte - fige), si bien
// que ce qui a ete vendu depuis l'ouverture reste compte. La validation est
// definitive. Une ligne non comptee ne change rien.
import type {
  CompterInventaireDto,
  InventaireResumeView,
  InventaireView,
  LigneInventaireView,
  OuvrirInventaireDto,
  StatutInventaire,
} from '@baobaoheath/shared-types';
import { CategorieProduit } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { prochainNumero } from './numero.service';

/** Une feuille plus grande se fait par rayon. */
const LIGNES_MAX = 5000;

const LIBELLES_CATEGORIE: Record<string, string> = {
  MEDICAMENT: 'Médicaments', LAIT_INFANTILE: 'Laits infantiles', COMPLEMENT_ALIMENTAIRE: 'Compléments alimentaires',
  COSMETIQUE: 'Cosmétiques', HYGIENE: 'Hygiène', PARAPHARMACIE: 'Parapharmacie', DISPOSITIF_MEDICAL: 'Dispositifs médicaux', AUTRE: 'Autres',
};

async function officineDe(user: JwtPayload): Promise<string> {
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  return u.idStructure;
}

const nom = (u: { prenom: string; nom: string } | null) => (u ? `${u.prenom} ${u.nom}` : null);

const SELECTION = {
  id: true, numero: true, libelle: true, statut: true, ouvertLe: true, closLe: true, idStructure: true,
  ouvertPar: { select: { prenom: true, nom: true } },
  closPar: { select: { prenom: true, nom: true } },
  lignes: {
    select: {
      id: true, idLot: true, quantiteFigee: true, quantiteComptee: true, motifEcart: true,
      lot: { select: { numeroLot: true, datePeremption: true, prixAchatGnf: true, idStock: true, stock: { select: { unite: true, idMedicament: true, medicament: { select: { libelle: true } } } } } },
    },
    orderBy: [{ lot: { stock: { medicament: { libelle: 'asc' as const } } } }, { lot: { datePeremption: 'asc' as const } }],
  },
};
type Ligne = {
  id: string; idLot: string; quantiteFigee: number; quantiteComptee: number | null; motifEcart: string | null;
  lot: { numeroLot: string | null; datePeremption: Date | null; prixAchatGnf: number; idStock: string; stock: { unite: string; idMedicament: string; medicament: { libelle: string } } };
};
type Feuille = {
  id: string; numero: string; libelle: string; statut: StatutInventaire; ouvertLe: Date; closLe: Date | null; idStructure: string;
  ouvertPar: { prenom: string; nom: string }; closPar: { prenom: string; nom: string } | null; lignes: Ligne[];
};

function versLigne(l: Ligne): LigneInventaireView {
  const ecart = l.quantiteComptee === null ? null : l.quantiteComptee - l.quantiteFigee;
  return {
    id: l.id, idLot: l.idLot, produit: l.lot.stock.medicament.libelle, numeroLot: l.lot.numeroLot,
    datePeremption: l.lot.datePeremption?.toISOString() ?? null, unite: l.lot.stock.unite,
    quantiteFigee: l.quantiteFigee, quantiteComptee: l.quantiteComptee, ecart, motifEcart: l.motifEcart,
    valeurEcartGnf: ecart === null ? null : ecart * l.lot.prixAchatGnf,
  };
}

function versResume(f: Feuille): InventaireResumeView {
  const lignes = f.lignes.map(versLigne);
  const ecarts = lignes.filter((l) => l.ecart !== null && l.ecart !== 0);
  return {
    id: f.id, numero: f.numero, libelle: f.libelle, statut: f.statut, ouvertLe: f.ouvertLe.toISOString(), ouvertPar: nom(f.ouvertPar)!,
    closLe: f.closLe?.toISOString() ?? null, closPar: nom(f.closPar),
    lignes: lignes.length, comptees: lignes.filter((l) => l.quantiteComptee !== null).length,
    ecarts: ecarts.length, valeurEcartsGnf: ecarts.reduce((t, l) => t + (l.valeurEcartGnf ?? 0), 0),
  };
}

function versVue(f: Feuille): InventaireView {
  return { ...versResume(f), detail: f.lignes.map(versLigne) };
}

async function feuille(idStructure: string, id: string): Promise<Feuille> {
  const f = (await prisma.inventaire.findFirst({ where: { id, idStructure }, select: SELECTION })) as Feuille | null;
  if (!f) throw new NotFoundError('Inventaire introuvable');
  return f;
}

/** Ouvrir une feuille : les lots du perimetre, figes a l'instant. */
export async function ouvrirInventaire(user: JwtPayload, dto: OuvrirInventaireDto): Promise<InventaireView> {
  const idStructure = await officineDe(user);
  let libelle = 'Toute la pharmacie';
  let filtre: Record<string, unknown> = {};
  if (dto.perimetre === 'RAYON') {
    const rayon = await prisma.rayonOfficine.findFirst({ where: { id: dto.valeur ?? '', idStructure }, select: { id: true, nom: true } });
    if (!rayon) throw new NotFoundError('Rayon introuvable dans votre officine');
    libelle = `Rayon ${rayon.nom}`;
    filtre = { idRayon: rayon.id };
  } else if (dto.perimetre === 'CATEGORIE') {
    if (!dto.valeur || !(Object.values(CategorieProduit) as string[]).includes(dto.valeur)) throw new ValidationError('Categorie inconnue');
    libelle = LIBELLES_CATEGORIE[dto.valeur] ?? dto.valeur;
    filtre = { medicament: { categorie: dto.valeur } };
  } else if (dto.valeur) {
    throw new ValidationError('Toute la pharmacie : pas de rayon ni de categorie');
  }

  const deja = await prisma.inventaire.findFirst({ where: { idStructure, statut: 'OUVERT' }, select: { numero: true } });
  if (deja) throw new ConflictError(`Un inventaire est deja ouvert (${deja.numero}) : validez-le ou annulez-le d'abord`);

  const lots = await prisma.lotStock.findMany({
    where: { quantite: { gt: 0 }, stock: { idStructure, ...filtre } },
    select: { id: true, quantite: true },
    take: LIGNES_MAX + 1,
  });
  if (lots.length === 0) throw new ValidationError('Aucun lot en stock dans ce perimetre');
  if (lots.length > LIGNES_MAX) throw new ValidationError(`Plus de ${LIGNES_MAX} lots : faites l'inventaire par rayon ou par categorie`);

  let id: string;
  try {
    id = await prisma.$transaction(async (tx) => {
      const numero = await prochainNumero('IV', tx);
      const cree = await tx.inventaire.create({
        data: { numero, idStructure, perimetre: dto.perimetre, valeur: dto.perimetre === 'TOUT' ? null : dto.valeur!, libelle, idOuvertPar: user.userId },
        select: { id: true },
      });
      await tx.ligneInventaire.createMany({ data: lots.map((l) => ({ idInventaire: cree.id, idLot: l.id, quantiteFigee: l.quantite })) });
      return cree.id;
    });
  } catch (e: unknown) {
    if ((e as { code?: string }).code === 'P2002') throw new ConflictError('Un inventaire vient d etre ouvert');
    throw e;
  }
  return versVue(await feuille(idStructure, id));
}

/** L'inventaire ouvert, s'il y en a un. */
export async function inventaireOuvert(user: JwtPayload): Promise<InventaireView | null> {
  const idStructure = await officineDe(user);
  const ouvert = await prisma.inventaire.findFirst({ where: { idStructure, statut: 'OUVERT' }, select: { id: true } });
  return ouvert ? versVue(await feuille(idStructure, ouvert.id)) : null;
}

export async function inventaire(user: JwtPayload, id: string): Promise<InventaireView> {
  return versVue(await feuille(await officineDe(user), id));
}

/** Les derniers inventaires, sans le detail. */
export async function historique(user: JwtPayload): Promise<InventaireResumeView[]> {
  const idStructure = await officineDe(user);
  const lignes = (await prisma.inventaire.findMany({ where: { idStructure }, select: SELECTION, orderBy: { ouvertLe: 'desc' }, take: 20 })) as Feuille[];
  return lignes.map(versResume);
}

/** Saisir le compte de lignes ; un ecart demande un motif. `null` efface la saisie. */
export async function compter(user: JwtPayload, id: string, dto: CompterInventaireDto, maintenant: Date = new Date()): Promise<InventaireView> {
  const idStructure = await officineDe(user);
  const f = await feuille(idStructure, id);
  if (f.statut !== 'OUVERT') throw new ConflictError('Cet inventaire est clos');
  const parId = new Map(f.lignes.map((l) => [l.id, l]));
  for (const s of dto.lignes) {
    const l = parId.get(s.idLigne);
    if (!l) throw new NotFoundError('Ligne introuvable dans cet inventaire');
    if (s.quantiteComptee !== null && (!Number.isInteger(s.quantiteComptee) || s.quantiteComptee < 0)) throw new ValidationError('Une quantite comptee est un entier positif ou nul');
    if (s.quantiteComptee !== null && s.quantiteComptee !== l.quantiteFigee && (s.motifEcart?.trim().length ?? 0) < 3) {
      throw new ValidationError(`Donnez le motif de l'ecart pour ${l.lot.stock.medicament.libelle}${l.lot.numeroLot ? ` (lot ${l.lot.numeroLot})` : ''}`);
    }
  }
  await prisma.$transaction(async (tx) => {
    for (const s of dto.lignes) {
      const l = parId.get(s.idLigne)!;
      const compte = s.quantiteComptee;
      await tx.ligneInventaire.update({
        where: { id: l.id },
        data: compte === null
          ? { quantiteComptee: null, motifEcart: null, compteLe: null, idComptePar: null }
          : { quantiteComptee: compte, motifEcart: compte === l.quantiteFigee ? null : s.motifEcart!.trim(), compteLe: maintenant, idComptePar: user.userId },
      });
    }
  });
  return versVue(await feuille(idStructure, id));
}

/** Le titulaire valide : les ecarts comptes s'appliquent aux lots. Definitif. */
export async function valider(user: JwtPayload, id: string, maintenant: Date = new Date()): Promise<InventaireView> {
  const idStructure = await officineDe(user);
  const f = await feuille(idStructure, id);
  if (f.statut !== 'OUVERT') throw new ConflictError('Cet inventaire est clos');
  const ecarts = f.lignes.filter((l) => l.quantiteComptee !== null && l.quantiteComptee !== l.quantiteFigee);
  if (f.lignes.every((l) => l.quantiteComptee === null)) throw new ValidationError('Aucune ligne comptee : rien a valider');

  await prisma.$transaction(async (tx) => {
    const clos = await tx.inventaire.updateMany({ where: { id: f.id, statut: 'OUVERT' }, data: { statut: 'VALIDE', closLe: maintenant, idClosPar: user.userId } });
    if (clos.count !== 1) throw new ConflictError('Cet inventaire vient d etre clos');
    for (const l of ecarts) {
      const delta = l.quantiteComptee! - l.quantiteFigee;
      // Par difference : ce qui a ete vendu depuis l'ouverture reste sorti.
      const lot = await tx.lotStock.updateMany({
        where: { id: l.idLot, ...(delta < 0 ? { quantite: { gte: -delta } } : {}) },
        data: { quantite: { increment: delta } },
      });
      if (lot.count !== 1) {
        throw new ConflictError(`${l.lot.stock.medicament.libelle}${l.lot.numeroLot ? ` (lot ${l.lot.numeroLot})` : ''} : le lot a moins que l'ecart a retirer, recomptez cette ligne`);
      }
      await tx.stock.update({ where: { id: l.lot.idStock }, data: { quantite: { increment: delta } } });
      await tx.mouvementStock.create({
        data: {
          type: 'AJUSTEMENT', quantite: delta, reference: f.id, motif: `Inventaire ${f.numero} : ${l.motifEcart ?? ''}`.trim(),
          idStructure, idMedicament: l.lot.stock.idMedicament, idStock: l.lot.idStock, idLot: l.idLot, idUtilisateur: user.userId,
        },
      });
    }
  });
  return versVue(await feuille(idStructure, id));
}

/** Annuler une feuille ouverte : rien ne change dans le stock. */
export async function annuler(user: JwtPayload, id: string, maintenant: Date = new Date()): Promise<InventaireView> {
  const idStructure = await officineDe(user);
  const f = await feuille(idStructure, id);
  if (f.statut !== 'OUVERT') throw new ConflictError('Cet inventaire est clos');
  await prisma.inventaire.updateMany({ where: { id: f.id, statut: 'OUVERT' }, data: { statut: 'ANNULE', closLe: maintenant, idClosPar: user.userId } });
  return versVue(await feuille(idStructure, id));
}
