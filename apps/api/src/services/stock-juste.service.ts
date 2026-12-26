// services/stock-juste.service.ts — PH1 (2026-12-26) : un stock juste.
//
// 1. **Sortie sans vente** : perte, casse, perime, usage interne, don. Le lot,
//    le total et la valeur du stock restent vrais ; la sortie porte sa raison.
// 2. **Quarantaine** : un lot douteux reste compte mais ne se vend plus
//    (`consommerLots` l'ignore), jusqu'a la levee.
// 3. **Rappel de lot** : les ventes qui ont servi ce lot (les lignes de vente
//    gardent les lots consommes), puis un message aux patients par
//    notification et e-mail. Jamais de SMS. Le lot passe en quarantaine.
import type {
  CategorieSortieStock,
  RappelLotView,
  SortieStockView,
  VenteDuLotView,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { envoyerAvisStructure } from './email.service';
import { notifierSansBloquer } from './notification.service';

export const LIBELLES_SORTIE: Record<CategorieSortieStock, string> = {
  PERTE: 'Perte',
  CASSE: 'Casse',
  PERIME: 'Périmé',
  USAGE_INTERNE: 'Usage interne',
  DON: 'Don',
};

/** Un rappel previent au plus ce nombre de patients d'un coup. */
const RAPPEL_MAX_VENTES = 2000;

async function officineDe(user: JwtPayload): Promise<string> {
  const u = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!u?.idStructure) throw new ForbiddenError('Aucune structure rattachee a votre compte');
  return u.idStructure;
}

const SELECTION_LOT = {
  id: true, numeroLot: true, quantite: true, prixAchatGnf: true, idStock: true, quarantaineDepuis: true,
  stock: { select: { idStructure: true, idMedicament: true, medicament: { select: { libelle: true } }, structure: { select: { nom: true } } } },
  rappel: { select: { creeLe: true, message: true, nombrePatients: true } },
};
type Lot = {
  id: string; numeroLot: string | null; quantite: number; prixAchatGnf: number; idStock: string; quarantaineDepuis: Date | null;
  stock: { idStructure: string | null; idMedicament: string; medicament: { libelle: string }; structure: { nom: string } | null };
  rappel: { creeLe: Date; message: string; nombrePatients: number } | null;
};

async function lotDeLOfficine(user: JwtPayload, idLot: string): Promise<Lot> {
  const idStructure = await officineDe(user);
  const lot = (await prisma.lotStock.findFirst({ where: { id: idLot, stock: { idStructure } }, select: SELECTION_LOT })) as Lot | null;
  if (!lot) throw new NotFoundError('Lot introuvable dans votre officine');
  return lot;
}

function motifValide(motif: string, min = 5, max = 300): string {
  const m = motif.trim();
  if (m.length < min || m.length > max) throw new ValidationError(`Le motif doit contenir entre ${min} et ${max} caracteres`);
  return m;
}

/** Declarer une sortie sans vente sur un lot. */
export async function declarerSortie(
  user: JwtPayload,
  idLot: string,
  dto: { categorie: CategorieSortieStock; quantite: number; motif: string },
): Promise<SortieStockView> {
  if (!Number.isInteger(dto.quantite) || dto.quantite < 1) throw new ValidationError('La quantite est un entier positif');
  const motif = motifValide(dto.motif);
  const lot = await lotDeLOfficine(user, idLot);
  if (dto.quantite > lot.quantite) throw new ValidationError(`Il reste ${lot.quantite} unite(s) dans ce lot`);

  const restante = await prisma.$transaction(async (tx) => {
    const l = await tx.lotStock.updateMany({ where: { id: lot.id, quantite: { gte: dto.quantite } }, data: { quantite: { decrement: dto.quantite } } });
    if (l.count !== 1) throw new ConflictError('Le lot vient de changer : rechargez puis recommencez');
    const s = await tx.stock.updateMany({ where: { id: lot.idStock, quantite: { gte: dto.quantite } }, data: { quantite: { decrement: dto.quantite } } });
    if (s.count !== 1) throw new ConflictError('Le stock total ne permet pas cette sortie : verifiez les lots');
    await tx.mouvementStock.create({
      data: {
        type: 'SORTIE',
        categorieSortie: dto.categorie,
        quantite: -dto.quantite,
        reference: lot.id,
        motif: `${LIBELLES_SORTIE[dto.categorie]} : ${motif}`,
        idStructure: lot.stock.idStructure!,
        idMedicament: lot.stock.idMedicament,
        idStock: lot.idStock,
        idLot: lot.id,
        idUtilisateur: user.userId,
      },
    });
    return lot.quantite - dto.quantite;
  });

  return { idLot: lot.id, quantiteSortie: dto.quantite, quantiteRestante: restante, valeurGnf: dto.quantite * lot.prixAchatGnf };
}

/** Mettre un lot en quarantaine : il reste compte, il ne se vend plus. */
export async function mettreEnQuarantaine(user: JwtPayload, idLot: string, motif: string, maintenant: Date = new Date()): Promise<void> {
  const m = motifValide(motif);
  const lot = await lotDeLOfficine(user, idLot);
  if (lot.quarantaineDepuis) throw new ConflictError('Ce lot est deja en quarantaine');
  const r = await prisma.lotStock.updateMany({
    where: { id: lot.id, quarantaineDepuis: null },
    data: { quarantaineDepuis: maintenant, motifQuarantaine: m, idQuarantainePar: user.userId },
  });
  if (r.count !== 1) throw new ConflictError('Ce lot est deja en quarantaine');
}

/** Lever la quarantaine : le doute est leve. Un lot rappele y reste. */
export async function leverQuarantaine(user: JwtPayload, idLot: string): Promise<void> {
  const lot = await lotDeLOfficine(user, idLot);
  if (!lot.quarantaineDepuis) throw new ConflictError("Ce lot n'est pas en quarantaine");
  if (lot.rappel) throw new ConflictError('Ce lot a ete rappele : il ne revient pas a la vente');
  await prisma.lotStock.updateMany({
    where: { id: lot.id },
    data: { quarantaineDepuis: null, motifQuarantaine: null, idQuarantainePar: null },
  });
}

type LigneServie = {
  quantite: number; lotsConsommes: unknown;
  vente: { id: string; numero: string; creeLe: Date; patient: { idUtilisateur: string; utilisateur: { prenom: string; nom: string; email: string | null } } | null };
};

async function ventesDuLot(idStructure: string, idLot: string): Promise<LigneServie[]> {
  return (await prisma.ligneVente.findMany({
    where: {
      // Les lignes de vente gardent `[{ idLot, quantite }]` : on cherche celles qui contiennent ce lot.
      lotsConsommes: { array_contains: [{ idLot }] },
      vente: { idStructure, statut: { not: 'ANNULEE' } },
    },
    select: {
      quantite: true, lotsConsommes: true,
      vente: { select: { id: true, numero: true, creeLe: true, patient: { select: { idUtilisateur: true, utilisateur: { select: { prenom: true, nom: true, email: true } } } } } },
    },
    orderBy: { vente: { creeLe: 'desc' } },
    take: RAPPEL_MAX_VENTES,
  })) as LigneServie[];
}

/** Ce que ce lot a servi : la quantite de ce lot dans la ligne, pas toute la ligne. */
function quantiteDuLot(lotsConsommes: unknown, idLot: string): number {
  if (!Array.isArray(lotsConsommes)) return 0;
  return lotsConsommes
    .filter((x): x is { idLot: string; quantite: number } => !!x && typeof x === 'object' && (x as { idLot?: unknown }).idLot === idLot)
    .reduce((t, x) => t + (Number(x.quantite) || 0), 0);
}

/** Les ventes et les patients servis avec ce lot. */
export async function rappelDuLot(user: JwtPayload, idLot: string): Promise<RappelLotView> {
  const lot = await lotDeLOfficine(user, idLot);
  const lignes = await ventesDuLot(lot.stock.idStructure!, lot.id);
  const ventes: VenteDuLotView[] = lignes.map((l) => ({
    idVente: l.vente.id,
    numero: l.vente.numero,
    le: l.vente.creeLe.toISOString(),
    quantite: quantiteDuLot(l.lotsConsommes, lot.id),
    patient: l.vente.patient ? { prenom: l.vente.patient.utilisateur.prenom, nom: l.vente.patient.utilisateur.nom, joignable: true } : null,
  }));
  const patients = new Set(lignes.filter((l) => l.vente.patient).map((l) => l.vente.patient!.idUtilisateur));
  return {
    lot: { id: lot.id, numeroLot: lot.numeroLot, medicament: lot.stock.medicament.libelle, quantite: lot.quantite, enQuarantaine: !!lot.quarantaineDepuis },
    ventes,
    nombrePatients: patients.size,
    ventesSansPatient: lignes.filter((l) => !l.vente.patient).length,
    dejaRappele: lot.rappel ? { le: lot.rappel.creeLe.toISOString(), message: lot.rappel.message, nombrePatients: lot.rappel.nombrePatients } : null,
  };
}

/** Lancer le rappel : quarantaine, une trace, un message a chaque patient servi (une seule fois). */
export async function lancerRappel(user: JwtPayload, idLot: string, message: string, maintenant: Date = new Date()): Promise<RappelLotView> {
  const texte = motifValide(message, 10, 1000);
  const lot = await lotDeLOfficine(user, idLot);
  if (lot.rappel) throw new ConflictError('Ce lot a deja ete rappele');
  const lignes = await ventesDuLot(lot.stock.idStructure!, lot.id);
  const patients = new Map<string, { email: string | null }>();
  for (const l of lignes) if (l.vente.patient) patients.set(l.vente.patient.idUtilisateur, { email: l.vente.patient.utilisateur.email });

  try {
    await prisma.$transaction(async (tx) => {
      await tx.rappelLot.create({
        data: {
          idLot: lot.id, idStructure: lot.stock.idStructure!, message: texte,
          nombreVentes: lignes.length, nombrePatients: patients.size, idPar: user.userId,
        },
      });
      if (!lot.quarantaineDepuis) {
        await tx.lotStock.updateMany({
          where: { id: lot.id, quarantaineDepuis: null },
          data: { quarantaineDepuis: maintenant, motifQuarantaine: `Rappel : ${texte.slice(0, 250)}`, idQuarantainePar: user.userId },
        });
      }
    });
  } catch (e: unknown) {
    if ((e as { code?: string }).code === 'P2002') throw new ConflictError('Ce lot a deja ete rappele');
    throw e;
  }

  const officine = lot.stock.structure?.nom ?? 'Votre pharmacie';
  const produit = `${lot.stock.medicament.libelle}${lot.numeroLot ? ` (lot ${lot.numeroLot})` : ''}`;
  const lien = `${process.env['FRONTEND_URL'] ?? ''}/patient/commandes`;
  for (const [idUtilisateur, p] of patients) {
    await notifierSansBloquer({
      idUtilisateur,
      type: 'RAPPEL_LOT',
      titre: `Rappel : ${lot.stock.medicament.libelle}`,
      contenu: `${officine} rappelle ${produit}. ${texte}`,
      lienAction: '/patient/commandes',
      metadonnees: { idLot: lot.id },
    });
    if (p.email) {
      try {
        await envoyerAvisStructure({
          destinataire: p.email,
          nomStructure: officine,
          sujet: `Rappel d'un médicament : ${lot.stock.medicament.libelle}`,
          titre: 'Rappel d’un médicament',
          lignes: [`Produit rappelé : ${produit}`, texte],
          lien,
          libelleLien: 'Ouvrir mon espace',
          mention: "Vous recevez cet e-mail parce que ce médicament vous a été vendu par cette pharmacie.",
        });
      } catch (e: unknown) {
        logger.warn('[RAPPEL_LOT] e-mail non envoye', { idLot: lot.id, erreur: (e as Error).message });
      }
    }
  }
  return rappelDuLot(user, idLot);
}
