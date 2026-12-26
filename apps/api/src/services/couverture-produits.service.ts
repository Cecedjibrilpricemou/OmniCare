/**
 * 2026-12-26 : la couverture produit par produit, fixee par la compagnie.
 *
 * Les regles par categorie restent la base (« l'hygiene n'est pas prise »).
 * Un produit precis passe avant sa categorie :
 * - exclu : jamais pris, meme parmi les medicaments couverts ;
 * - pris : couvert meme si sa categorie est exclue, au taux donne ou a celui
 *   de la carte.
 * Exclure toutes les categories puis prendre des produits donne une liste
 * fermee. Le detail fige sur chaque vente ne change pas apres coup.
 */
import { prisma } from '../config/prisma';
import type { FixerProduitCouvertureDto, ProduitCatalogueAssureurView, ProduitCouvertureView } from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { NotFoundError, ValidationError } from '../utils/app-error';
import { normaliserPourEmpreinte } from '../utils/encryption.utils';
import { assureurDe } from './assurance.service';
import { logger } from '../config/logger';

const PRODUIT = { id: true, libelle: true, dci: true, forme: true, dosage: true, categorie: true } as const;

export async function mesProduitsCouverture(user: JwtPayload): Promise<ProduitCouvertureView[]> {
  const { id } = await assureurDe(user);
  const lignes = await prisma.produitCouvertureAssureur.findMany({
    where: { idAssureur: id },
    include: { medicament: { select: PRODUIT } },
    orderBy: [{ exclu: 'desc' }, { modifieLe: 'desc' }],
    take: 1000,
  });
  return lignes.map((l) => ({
    idMedicament: l.idMedicament, libelle: l.medicament.libelle, dci: l.medicament.dci, categorie: l.medicament.categorie,
    exclu: l.exclu, tauxPourcent: l.tauxPourcent, motif: l.motif, modifieLe: l.modifieLe.toISOString(),
  }));
}

/** Chercher dans le catalogue national, par nom, DCI ou AMM. */
export async function rechercherProduits(user: JwtPayload, q: string): Promise<ProduitCatalogueAssureurView[]> {
  const { id } = await assureurDe(user);
  const mots = normaliserPourEmpreinte(q ?? '').split(' ').filter((m) => m.length >= 2).slice(0, 5);
  if (mots.length === 0) return [];
  const produits = await prisma.medicament.findMany({
    where: {
      idStructure: null,
      estActif: true,
      AND: mots.map((mot) => ({
        OR: [
          { rechercheTexte: { contains: mot } },
          { libelle: { contains: mot, mode: 'insensitive' as const } },
          { dci: { contains: mot, mode: 'insensitive' as const } },
          { numeroAmm: { contains: mot.toUpperCase() } },
        ],
      })),
    },
    select: PRODUIT,
    orderBy: { libelle: 'asc' },
    take: 30,
  });
  const regles = produits.length
    ? await prisma.produitCouvertureAssureur.findMany({ where: { idAssureur: id, idMedicament: { in: produits.map((p) => p.id) } }, select: { idMedicament: true, exclu: true, tauxPourcent: true } })
    : [];
  const parProduit = new Map(regles.map((r) => [r.idMedicament, { exclu: r.exclu, tauxPourcent: r.tauxPourcent }]));
  return produits.map((p) => ({
    idMedicament: p.id, libelle: p.libelle, dci: p.dci, forme: p.forme, dosage: p.dosage, categorie: p.categorie,
    regle: parProduit.get(p.id) ?? null,
  }));
}

export async function fixerProduitCouverture(user: JwtPayload, idMedicament: string, dto: FixerProduitCouvertureDto): Promise<ProduitCouvertureView[]> {
  const { id } = await assureurDe(user);
  const taux = dto.exclu ? null : dto.tauxPourcent ?? null;
  if (taux !== null && (!Number.isInteger(taux) || taux < 1 || taux > 100)) {
    throw new ValidationError('Le taux est un pourcentage de 1 a 100');
  }
  const motif = dto.motif?.trim() || null;
  if (motif && motif.length > 300) throw new ValidationError('Le motif depasse 300 caracteres');
  const produit = await prisma.medicament.findFirst({ where: { id: idMedicament, idStructure: null }, select: { id: true } });
  if (!produit) throw new NotFoundError('Produit introuvable au catalogue national');
  await prisma.produitCouvertureAssureur.upsert({
    where: { idAssureur_idMedicament: { idAssureur: id, idMedicament } },
    create: { idAssureur: id, idMedicament, exclu: dto.exclu, tauxPourcent: taux, motif, idCreePar: user.userId },
    update: { exclu: dto.exclu, tauxPourcent: taux, motif, idCreePar: user.userId },
  });
  logger.info('[ASSURANCE] couverture d un produit', { idAssureur: id, idMedicament, exclu: dto.exclu, taux, parQui: user.userId });
  return mesProduitsCouverture(user);
}

/** Le produit revient a la regle de sa categorie. */
export async function retirerProduitCouverture(user: JwtPayload, idMedicament: string): Promise<ProduitCouvertureView[]> {
  const { id } = await assureurDe(user);
  const r = await prisma.produitCouvertureAssureur.deleteMany({ where: { idAssureur: id, idMedicament } });
  if (r.count === 0) throw new NotFoundError('Aucune regle pour ce produit');
  logger.info('[ASSURANCE] produit rendu a sa categorie', { idAssureur: id, idMedicament, parQui: user.userId });
  return mesProduitsCouverture(user);
}
