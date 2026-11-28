// Le code-barres des boites, porte par la ligne de stock de l'officine
// (2026-11-28). Partage par le rangement et la creation d'un produit.
import { prisma } from '../config/prisma';
import { ConflictError } from '../utils/app-error';

/**
 * Un code-barres designe un seul produit de l'officine : sinon le scan a la
 * caisse ne saurait pas quoi vendre. Le message nomme le produit qui le porte
 * deja, pour que le pharmacien corrige la bonne ligne.
 *
 * L'index unique de la base reste le dernier mot : deux enregistrements
 * simultanes y butent, et l'erreur devient un 409 (error.middleware).
 */
export async function verifierCodeBarresLibre(idStructure: string, codeBarres: string, saufStock?: string): Promise<void> {
  const autre = await prisma.stock.findFirst({
    where: { idStructure, codeBarres, ...(saufStock ? { NOT: { id: saufStock } } : {}) },
    select: { medicament: { select: { libelle: true } } },
  });
  if (autre) {
    throw new ConflictError(`Ce code-barres est deja celui de « ${autre.medicament.libelle} »`);
  }
}
