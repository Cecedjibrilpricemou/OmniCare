// services/journal-connexions.service.ts — les connexions du personnel d'un
// etablissement (lot B des parametres, 2026-12-15).
//
// La pharmacie avait deja le sien (le titulaire, /pharmacien/connexions).
// Le responsable d'une clinique, d'un hopital, d'un centre, d'un poste ou d'un
// laboratoire lit desormais celles de son etablissement : qui s'est connecte,
// quand, d'ou, et les tentatives echouees. Les evenements etaient deja
// enregistres avec la structure (auth.service) ; il manquait leur lecture.
//
// **Son etablissement seul** : la structure est celle du compte, jamais un
// parametre de la requete. Les tentatives d'un identifiant inconnu n'ont pas
// de structure : elles n'apparaissent pas ici (la plateforme les surveille).
import { prisma } from '../config/prisma';
import { ForbiddenError } from '../utils/app-error';

const SELECTION = {
  id: true,
  type: true,
  ipAdresse: true,
  userAgent: true,
  creeLe: true,
  utilisateur: { select: { id: true, prenom: true, nom: true, email: true, role: true } },
} as const;

/** Une page du journal d'une structure, la plus recente d'abord. */
export async function journalConnexionsDe(idStructure: string, page = 1, limit = 25) {
  const taille = Math.min(Math.max(Math.trunc(limit) || 25, 1), 100);
  const numeroPage = Math.min(Math.max(Math.trunc(page) || 1, 1), 1_000_000);
  const where = { idStructure };
  const [items, total] = await Promise.all([
    prisma.evenementConnexion.findMany({
      where,
      select: SELECTION,
      orderBy: { creeLe: 'desc' },
      skip: (numeroPage - 1) * taille,
      take: taille,
    }),
    prisma.evenementConnexion.count({ where }),
  ]);
  return { items, total, page: numeroPage, limit: taille, totalPages: Math.ceil(total / taille) };
}

/** Le responsable de l'etablissement lit le journal du sien. */
export async function journalConnexionsEtablissement(idAdmin: string, page = 1, limit = 25) {
  const admin = await prisma.utilisateur.findUnique({ where: { id: idAdmin }, select: { role: true, idStructure: true } });
  if (admin?.role !== 'ADMIN_STRUCTURE' || !admin.idStructure) {
    throw new ForbiddenError('Seul le responsable de l etablissement lit ses connexions');
  }
  return journalConnexionsDe(admin.idStructure, page, limit);
}
