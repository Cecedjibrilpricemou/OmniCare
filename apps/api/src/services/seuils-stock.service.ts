// services/seuils-stock.service.ts — les seuils du stock d'une pharmacie
// (lot B des parametres, 2026-12-15).
//
// Avant, tout produit entrait au stock avec un seuil d'alerte de 10, et un
// lot etait signale a 90 jours de sa peremption, pour toute la plateforme.
// Le titulaire fixe desormais les siens : une officine de quartier ne
// commande pas comme celle d'un CHU, et un sirop ne se perime pas comme un
// vaccin.
//
// Le titulaire seul les change ; son equipe les lit. Chaque changement va
// au journal d'audit, avec l'avant, l'apres, et le nombre de produits
// touches si le seuil a ete applique a tout le stock.
import type { SeuilsStockDto, SeuilsStockView } from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, ValidationError } from '../utils/app-error';
import { seuilsDe } from './seuils-stock-lecture';
import { estTitulaire, officineDe } from './vente.service';

export const SEUIL_MAX = 100_000;
export const DELAI_MIN = 7;
export const DELAI_MAX = 365;
export const MARGE_MAX_PCT = 200;

export async function lireSeuilsOfficine(user: JwtPayload): Promise<SeuilsStockView> {
  const idStructure = await officineDe(user.userId);
  const [seuils, nbProduits, titulaire] = await Promise.all([
    seuilsDe(idStructure),
    prisma.stock.count({ where: { idStructure } }),
    estTitulaire(user.userId),
  ]);
  return { ...seuils, nbProduits, modifiable: titulaire };
}

export async function definirSeuilsOfficine(user: JwtPayload, dto: SeuilsStockDto): Promise<SeuilsStockView> {
  const idStructure = await officineDe(user.userId);
  if (!(await estTitulaire(user.userId))) throw new ForbiddenError('Reserve au titulaire de la pharmacie');
  const { seuilAlerteDefaut, delaiPeremptionJours } = dto;
  if (!Number.isInteger(seuilAlerteDefaut) || seuilAlerteDefaut < 0 || seuilAlerteDefaut > SEUIL_MAX) {
    throw new ValidationError(`Le seuil d'alerte est un nombre entier entre 0 et ${SEUIL_MAX}`);
  }
  if (!Number.isInteger(delaiPeremptionJours) || delaiPeremptionJours < DELAI_MIN || delaiPeremptionJours > DELAI_MAX) {
    throw new ValidationError(`Le delai de peremption est un nombre de jours entre ${DELAI_MIN} et ${DELAI_MAX}`);
  }
  const avant = await seuilsDe(idStructure);
  // 2026-12-26 : la marge par defaut de l'officine ; absente, elle ne change pas.
  const margeDefautPct = dto.margeDefautPct ?? avant.margeDefautPct;
  if (!Number.isInteger(margeDefautPct) || margeDefautPct < 0 || margeDefautPct > MARGE_MAX_PCT) {
    throw new ValidationError(`La marge par defaut est un pourcentage entier entre 0 et ${MARGE_MAX_PCT}`);
  }
  const apres = { seuilAlerteDefaut, delaiPeremptionJours, margeDefautPct };
  const appliquer = dto.appliquerAuxProduits === true;
  if (avant.seuilAlerteDefaut === seuilAlerteDefaut && avant.delaiPeremptionJours === delaiPeremptionJours && avant.margeDefautPct === margeDefautPct && !appliquer) {
    return lireSeuilsOfficine(user);
  }

  await prisma.$transaction(async (tx) => {
    await tx.seuilsStock.upsert({
      where: { idStructure },
      create: { idStructure, ...apres, idModifiePar: user.userId },
      update: { ...apres, idModifiePar: user.userId },
    });
    const produitsMisAJour = appliquer
      ? (await tx.stock.updateMany({ where: { idStructure }, data: { seuilAlerte: seuilAlerteDefaut } })).count
      : 0;
    await tx.journalAudit.create({
      data: {
        action: 'SEUILS_STOCK_MODIFIES', ressource: 'seuils_stock', idRessource: idStructure, idUtilisateur: user.userId,
        metadonnees: { avant: { ...avant }, apres, produitsMisAJour },
      },
    });
  });
  return lireSeuilsOfficine(user);
}
