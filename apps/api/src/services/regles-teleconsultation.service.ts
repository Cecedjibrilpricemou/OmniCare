// src/services/regles-teleconsultation.service.ts
//
// Lot T2 (2026-12-11) : chaque clinique choisit de proposer la consultation
// en ligne.
//
// L'ouverture a deux niveaux : l'administration l'ouvre pour tout le pays
// (reglage du lot T1), **et** la clinique la propose. Le patient ne voit
// « En ligne » que pour les cliniques qui la proposent.
//
// **Seul le responsable de la clinique** (ADMIN_STRUCTURE) coche la case,
// choisit ses consultations en ligne et la duree d'une seance. Pas de
// delegation : un metier qui gere les tarifs ne decide pas d'ouvrir un
// nouveau mode de soin. Chaque changement va au journal d'audit, avec l'avant
// et l'apres.
//
// Lot T7 (2026-12-14) : la clinique coche **plusieurs** consultations, au
// prix de ses tarifs (le meme qu'au cabinet). Le patient choisit la sienne a
// la derniere etape de sa demande ; la facture reprend le prix qu'il a vu.
//
// Lot T6 (2026-12-12) : la regle d'annulation (delai sans frais, part rendue
// apres ce delai ou en cas d'absence). Figee sur chaque seance a
// l'acceptation, comme le prix : un changement ne touche pas une seance deja
// fixee.
import {
  DELAI_ANNULATION_DEFAUT_HEURES, DELAI_ANNULATION_MAX_HEURES, REMBOURSEMENT_TARDIF_DEFAUT_POURCENT,
  DUREE_SEANCE_DEFAUT, DUREE_SEANCE_MAX, DUREE_SEANCE_MIN,
  type ConsultationEnLigneView, type ReglesTeleconsultationDto, type ReglesTeleconsultationView,
} from '@baobaoheath/shared-types';
import { Role } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError, ValidationError } from '../utils/app-error';
import { getValeursParametres } from './parametres.service';
import { TYPES_AVEC_TARIFS } from './tarifs-clinique.service';

/** L'acte d'une seance en ligne est une consultation, rien d'autre. */
const CATEGORIE_SEANCE = 'CONSULTATION';

/** L'etablissement du responsable connecte ; personne d'autre. */
async function etablissementDuResponsable(idUtilisateur: string): Promise<string> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: idUtilisateur },
    select: { role: true, idStructure: true, structure: { select: { type: true } } },
  });
  if (u?.role !== Role.ADMIN_STRUCTURE || !u.idStructure || !u.structure) {
    throw new ForbiddenError('Reserve au responsable de l etablissement');
  }
  if (!TYPES_AVEC_TARIFS.includes(u.structure.type)) {
    throw new ForbiddenError('Ce type de structure ne recoit pas de consultation');
  }
  return u.idStructure;
}

async function actesDeConsultation(idStructure: string) {
  return prisma.acteTarife.findMany({
    where: { idStructure, actif: true, categorie: CATEGORIE_SEANCE },
    select: { id: true, libelle: true, prixGnf: true, proposeEnLigne: true },
    orderBy: { libelle: 'asc' },
  });
}

/** Ce qu'un patient peut choisir en ligne : actif, consultation, coche. */
const PROPOSE_EN_LIGNE = { actif: true, categorie: CATEGORIE_SEANCE, proposeEnLigne: true } as const;

const CHAMPS_REGLES = {
  proposee: true, dureeMinutes: true, delaiAnnulationHeures: true, remboursementTardifPourcent: true,
} as const;

async function reglesBrutes(idStructure: string) {
  const r = await prisma.reglesTeleconsultation.findUnique({
    where: { idStructure },
    select: CHAMPS_REGLES,
  });
  return r ?? {
    proposee: false, dureeMinutes: DUREE_SEANCE_DEFAUT,
    delaiAnnulationHeures: DELAI_ANNULATION_DEFAUT_HEURES, remboursementTardifPourcent: REMBOURSEMENT_TARDIF_DEFAUT_POURCENT,
  };
}

export async function lireReglesTeleconsultation(idUtilisateur: string): Promise<ReglesTeleconsultationView> {
  const idStructure = await etablissementDuResponsable(idUtilisateur);
  const [regles, actes, { teleconsultation }] = await Promise.all([
    reglesBrutes(idStructure), actesDeConsultation(idStructure), getValeursParametres(),
  ]);
  return { ...regles, ouverteNationalement: teleconsultation.ouverte, actes };
}

export async function definirReglesTeleconsultation(
  idUtilisateur: string,
  dto: ReglesTeleconsultationDto,
): Promise<ReglesTeleconsultationView> {
  const idStructure = await etablissementDuResponsable(idUtilisateur);
  const duree = dto.dureeMinutes;
  if (!Number.isInteger(duree) || duree < DUREE_SEANCE_MIN || duree > DUREE_SEANCE_MAX) {
    throw new ValidationError(`La duree d une seance va de ${DUREE_SEANCE_MIN} a ${DUREE_SEANCE_MAX} minutes`);
  }
  const ids = [...new Set(dto.idsActesEnLigne)];
  if (ids.length > 0) {
    const trouves = await prisma.acteTarife.count({
      where: { id: { in: ids }, idStructure, actif: true, categorie: CATEGORIE_SEANCE },
    });
    if (trouves !== ids.length) throw new ValidationError('Choisissez des consultations actives de votre etablissement');
  }
  const delai = dto.delaiAnnulationHeures;
  if (!Number.isInteger(delai) || delai < 0 || delai > DELAI_ANNULATION_MAX_HEURES) {
    throw new ValidationError(`Le delai d annulation va de 0 a ${DELAI_ANNULATION_MAX_HEURES} heures`);
  }
  const pourcent = dto.remboursementTardifPourcent;
  if (!Number.isInteger(pourcent) || pourcent < 0 || pourcent > 100) {
    throw new ValidationError('La part remboursee va de 0 a 100 %');
  }
  // Proposer sans consultation laisserait le patient sans rien a choisir.
  if (dto.proposee && ids.length === 0) throw new ValidationError('Cochez au moins une consultation a proposer en ligne');

  const reglage = {
    proposee: dto.proposee, dureeMinutes: duree,
    delaiAnnulationHeures: delai, remboursementTardifPourcent: pourcent,
  };
  await prisma.$transaction(async (tx) => {
    const avantRegles = await tx.reglesTeleconsultation.findUnique({
      where: { idStructure },
      select: CHAMPS_REGLES,
    });
    const avantActes = await tx.acteTarife.findMany({
      where: { idStructure, proposeEnLigne: true }, select: { id: true }, orderBy: { id: 'asc' },
    });
    await tx.reglesTeleconsultation.upsert({
      where: { idStructure },
      create: { idStructure, ...reglage, idModifiePar: idUtilisateur },
      update: { ...reglage, idModifiePar: idUtilisateur },
    });
    // Les cochees le sont, toutes les autres de la clinique ne le sont plus.
    await tx.acteTarife.updateMany({
      where: { idStructure, proposeEnLigne: true, id: { notIn: ids } },
      data: { proposeEnLigne: false },
    });
    if (ids.length > 0) {
      await tx.acteTarife.updateMany({ where: { idStructure, id: { in: ids } }, data: { proposeEnLigne: true } });
    }
    await tx.journalAudit.create({
      data: {
        action: 'REGLAGE_TELECONSULTATION', ressource: 'regles_teleconsultation', idRessource: idStructure,
        idUtilisateur,
        metadonnees: {
          avant: avantRegles ? { ...avantRegles, idsActesEnLigne: avantActes.map((a) => a.id) } : null,
          apres: { ...reglage, idsActesEnLigne: [...ids].sort() },
        },
      },
    });
  });
  return lireReglesTeleconsultation(idUtilisateur);
}

/**
 * Les consultations en ligne de chaque etablissement qui la propose, pour
 * l'ecran du patient. Une clinique sans consultation cochee active ne la
 * propose plus.
 */
export async function consultationsProposees(): Promise<Record<string, ConsultationEnLigneView[]>> {
  const actes = await prisma.acteTarife.findMany({
    where: {
      ...PROPOSE_EN_LIGNE,
      structure: { estActive: true, reglesTeleconsultation: { is: { proposee: true } } },
    },
    select: { id: true, libelle: true, prixGnf: true, idStructure: true },
    orderBy: [{ prixGnf: 'asc' }, { libelle: 'asc' }],
  });
  const parStructure: Record<string, ConsultationEnLigneView[]> = {};
  for (const a of actes) {
    (parStructure[a.idStructure] ??= []).push({ id: a.id, libelle: a.libelle, prixGnf: a.prixGnf });
  }
  return parStructure;
}

/**
 * Refuse si la consultation en ligne n'est pas ouverte dans cet
 * etablissement ; sinon rend la duree d'une seance et la regle d'annulation.
 * `idActeAncien` : l'acte de l'ancien choix unique, pour les demandes
 * envoyees avant le lot T7.
 */
export async function exigerProposee(idStructure: string): Promise<{
  idActeAncien: string | null; dureeMinutes: number; delaiAnnulationHeures: number; remboursementTardifPourcent: number;
}> {
  const { teleconsultation } = await getValeursParametres();
  if (!teleconsultation.ouverte) throw new ForbiddenError("La consultation en ligne n'est pas encore ouverte");
  const [r, offertes] = await Promise.all([
    prisma.reglesTeleconsultation.findUnique({ where: { idStructure }, select: { ...CHAMPS_REGLES, idActe: true } }),
    prisma.acteTarife.count({ where: { idStructure, ...PROPOSE_EN_LIGNE } }),
  ]);
  if (!r?.proposee || offertes === 0) {
    throw new ConflictError("Cet etablissement ne propose pas la consultation en ligne");
  }
  return {
    idActeAncien: r.idActe, dureeMinutes: r.dureeMinutes,
    delaiAnnulationHeures: r.delaiAnnulationHeures, remboursementTardifPourcent: r.remboursementTardifPourcent,
  };
}

/**
 * La consultation choisie par le patient : proposee en ligne par cet
 * etablissement, aujourd'hui. Rend son prix, que la facture reprendra.
 */
export async function consultationChoisie(idStructure: string, idActe: string): Promise<{ id: string; prixGnf: number }> {
  const acte = await prisma.acteTarife.findFirst({
    where: { id: idActe, idStructure, ...PROPOSE_EN_LIGNE },
    select: { id: true, prixGnf: true },
  });
  if (!acte) throw new ValidationError("Cette consultation n'est pas proposee en ligne par cet etablissement : choisissez-en une autre");
  return acte;
}
