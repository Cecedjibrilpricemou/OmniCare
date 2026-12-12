// src/services/prescription-distance.service.ts
//
// Lot T5 (2026-12-12) : ce qui se prescrit, ou non, en consultation en ligne.
//
//   - Un produit reglemente (Medicament.estReglemente : stupefiant,
//     psychotrope) ne se prescrit jamais a distance, d'office.
//   - L'administration nationale tient une liste de medicaments interdits a
//     distance, vide au depart : aucune liste n'est pre-remplie dans le code.
//   - La case « reglemente » : l'import du catalogue national et l'acceptation
//     d'une demande de produit peuvent la COCHER ; la DECOCHER n'est possible
//     que par l'administration nationale, avec un motif. Un re-import ne peut
//     donc jamais reautoriser a distance un produit reglemente.
//   - Chaque changement va au journal d'audit avec sa source (IMPORT,
//     ACCEPTATION, ADMIN) et l'identifiant du produit, jamais son nom dans un
//     texte medical.
//   - Ajouter un produit a la liste ne touche pas aux ordonnances deja signees.
import type { Prisma } from '../config/generated/client/client';
import {
  MESSAGE_INTERDIT_A_DISTANCE,
  type ProduitPrescriptionDistanceView,
  type RaisonInterditADistance,
  type SourceReglemente,
} from '@baobaoheath/shared-types';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { normaliserPourEmpreinte } from '../utils/encryption.utils';

/** L'administration nationale, seule a tenir la liste et a decocher. */
const ADMINISTRATION_NATIONALE = ['ADMIN_NATIONAL', 'SUPER_ADMIN'];

/** Le motif le plus court accepte : « ok » ne dit pas pourquoi. */
export const MOTIF_MIN = 5;

/** Le client ou la transaction : seul le journal y est ecrit. */
type Client = { journalAudit: { create: (args: { data: Prisma.JournalAuditUncheckedCreateInput }) => Promise<unknown> } };

function exigerAdministrationNationale(user: JwtPayload): void {
  if (!ADMINISTRATION_NATIONALE.includes(user.role)) {
    throw new ForbiddenError("Reserve a l'administration nationale");
  }
}

function motifValide(motif: string | undefined): string {
  const m = (motif ?? '').trim();
  if (m.length < MOTIF_MIN) throw new ValidationError(`Le motif doit faire au moins ${MOTIF_MIN} caracteres`);
  return m;
}

/** Un produit du catalogue national (les articles d'officine n'en font pas partie). */
async function produitNational(idMedicament: string) {
  const p = await prisma.medicament.findFirst({
    where: { id: idMedicament, idStructure: null },
    select: { id: true, estReglemente: true },
  });
  if (!p) throw new NotFoundError("Ce produit n'est pas au catalogue national");
  return p;
}

// ── Le journal ───────────────────────────────────────────────────────

/**
 * Trace un changement de la case « reglemente ». L'identifiant du produit,
 * jamais son nom ; le motif quand l'administration l'a donne.
 */
export async function tracerReglemente(
  client: Client,
  e: { idUtilisateur: string; idMedicament: string; avant: boolean; apres: boolean; source: SourceReglemente; motif?: string },
): Promise<void> {
  await client.journalAudit.create({
    data: {
      action: 'MEDICAMENT_REGLEMENTE',
      ressource: 'medicaments',
      idRessource: e.idMedicament,
      idUtilisateur: e.idUtilisateur,
      metadonnees: {
        idMedicament: e.idMedicament, avant: e.avant, apres: e.apres, source: e.source,
        ...(e.motif ? { motifAdministration: e.motif } : {}),
      },
    },
  });
}

// ── La regle a la prescription ───────────────────────────────────────

/** Pourquoi ce produit ne se prescrit pas a distance ; null s'il se prescrit. */
export async function raisonInterditADistance(idMedicament: string): Promise<RaisonInterditADistance | null> {
  const p = await prisma.medicament.findUnique({
    where: { id: idMedicament },
    select: { estReglemente: true, interditADistance: { select: { idMedicament: true } } },
  });
  if (!p) return null;
  if (p.estReglemente) return 'REGLEMENTE';
  return p.interditADistance ? 'LISTE' : null;
}

/** Refuse un produit interdit a distance, avec le message montre au medecin. */
export async function exigerPrescriptibleADistance(idMedicament: string): Promise<void> {
  if (await raisonInterditADistance(idMedicament)) throw new ConflictError(MESSAGE_INTERDIT_A_DISTANCE);
}

// ── L'ecran de l'administration nationale ────────────────────────────

const SELECTION_PRODUIT = {
  id: true, libelle: true, dci: true, forme: true, dosage: true, numeroAmm: true, estReglemente: true,
  interditADistance: { select: { motif: true, ajouteLe: true, idAjoutePar: true } },
} as const;

type LigneProduit = Prisma.MedicamentGetPayload<{ select: typeof SELECTION_PRODUIT }>;

async function versVues(lignes: LigneProduit[]): Promise<ProduitPrescriptionDistanceView[]> {
  const ids = [...new Set(lignes.flatMap((l) => (l.interditADistance ? [l.interditADistance.idAjoutePar] : [])))];
  const auteurs = ids.length
    ? await prisma.utilisateur.findMany({ where: { id: { in: ids } }, select: { id: true, prenom: true, nom: true } })
    : [];
  const parId = new Map(auteurs.map((a) => [a.id, { prenom: a.prenom, nom: a.nom }]));
  return lignes.map((l) => ({
    id: l.id, libelle: l.libelle, dci: l.dci, forme: l.forme, dosage: l.dosage, numeroAmm: l.numeroAmm,
    estReglemente: l.estReglemente,
    interditADistance: l.interditADistance
      ? {
          motif: l.interditADistance.motif,
          ajouteLe: l.interditADistance.ajouteLe.toISOString(),
          ajoutePar: parId.get(l.interditADistance.idAjoutePar) ?? null,
        }
      : null,
  }));
}

/** La liste nationale, et les produits reglementes (refuses d'office). */
export async function listerInterdits(user: JwtPayload): Promise<ProduitPrescriptionDistanceView[]> {
  exigerAdministrationNationale(user);
  const lignes = await prisma.medicament.findMany({
    where: { idStructure: null, OR: [{ estReglemente: true }, { interditADistance: { isNot: null } }] },
    select: SELECTION_PRODUIT,
    orderBy: { libelle: 'asc' },
    take: 500,
  });
  return versVues(lignes);
}

/** Chercher dans le catalogue national, pour ajouter ou cocher. */
export async function rechercherProduits(user: JwtPayload, q: string): Promise<ProduitPrescriptionDistanceView[]> {
  exigerAdministrationNationale(user);
  const mots = normaliserPourEmpreinte(q).split(' ').filter((m) => m.length >= 2).slice(0, 5);
  if (mots.length === 0) return [];
  const lignes = await prisma.medicament.findMany({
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
    select: SELECTION_PRODUIT,
    orderBy: { libelle: 'asc' },
    take: 30,
  });
  return versVues(lignes);
}

async function relire(idMedicament: string): Promise<ProduitPrescriptionDistanceView> {
  const l = await prisma.medicament.findUniqueOrThrow({ where: { id: idMedicament }, select: SELECTION_PRODUIT });
  return (await versVues([l]))[0]!;
}

export async function ajouterInterdit(user: JwtPayload, idMedicament: string, motifBrut: string): Promise<ProduitPrescriptionDistanceView> {
  exigerAdministrationNationale(user);
  const motif = motifValide(motifBrut);
  await produitNational(idMedicament);
  await prisma.$transaction(async (tx) => {
    const deja = await tx.medicamentInterditADistance.findUnique({ where: { idMedicament }, select: { idMedicament: true } });
    if (deja) throw new ConflictError('Ce produit est deja interdit a distance');
    await tx.medicamentInterditADistance.create({ data: { idMedicament, motif, idAjoutePar: user.userId } });
    await tx.journalAudit.create({
      data: {
        action: 'MEDICAMENT_INTERDIT_DISTANCE_AJOUT', ressource: 'medicaments', idRessource: idMedicament,
        idUtilisateur: user.userId, metadonnees: { idMedicament, motifAdministration: motif },
      },
    });
  });
  return relire(idMedicament);
}

export async function retirerInterdit(user: JwtPayload, idMedicament: string, motifBrut: string): Promise<ProduitPrescriptionDistanceView> {
  exigerAdministrationNationale(user);
  const motif = motifValide(motifBrut);
  await prisma.$transaction(async (tx) => {
    const supprime = await tx.medicamentInterditADistance.deleteMany({ where: { idMedicament } });
    if (supprime.count === 0) throw new NotFoundError("Ce produit n'est pas dans la liste");
    await tx.journalAudit.create({
      data: {
        action: 'MEDICAMENT_INTERDIT_DISTANCE_RETRAIT', ressource: 'medicaments', idRessource: idMedicament,
        idUtilisateur: user.userId, metadonnees: { idMedicament, motifAdministration: motif },
      },
    });
  });
  return relire(idMedicament);
}

/**
 * La case « reglemente » de l'administration nationale : cocher ou decocher,
 * toujours avec un motif. C'est le seul chemin qui puisse decocher.
 */
export async function definirReglemente(
  user: JwtPayload,
  idMedicament: string,
  reglemente: boolean,
  motifBrut: string,
): Promise<ProduitPrescriptionDistanceView> {
  exigerAdministrationNationale(user);
  const motif = motifValide(motifBrut);
  const produit = await produitNational(idMedicament);
  if (produit.estReglemente === reglemente) return relire(idMedicament);
  await prisma.$transaction(async (tx) => {
    const maj = await tx.medicament.updateMany({
      where: { id: idMedicament, estReglemente: produit.estReglemente },
      data: { estReglemente: reglemente },
    });
    if (maj.count === 0) throw new ConflictError('Ce produit vient de changer : rechargez');
    await tracerReglemente(tx, {
      idUtilisateur: user.userId, idMedicament, avant: produit.estReglemente, apres: reglemente, source: 'ADMIN', motif,
    });
  });
  return relire(idMedicament);
}
