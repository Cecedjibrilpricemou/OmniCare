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
// choisit l'acte facture et la duree d'une seance. Pas de delegation : un
// metier qui gere les tarifs ne decide pas d'ouvrir un nouveau mode de soin.
// Chaque changement va au journal d'audit, avec l'avant et l'apres.
//
// Lot T6 (2026-12-12) : la regle d'annulation (delai sans frais, part rendue
// apres ce delai ou en cas d'absence). Figee sur chaque seance a
// l'acceptation, comme le prix : un changement ne touche pas une seance deja
// fixee.
import {
  DELAI_ANNULATION_DEFAUT_HEURES, DELAI_ANNULATION_MAX_HEURES, REMBOURSEMENT_TARDIF_DEFAUT_POURCENT,
  DUREE_SEANCE_DEFAUT, DUREE_SEANCE_MAX, DUREE_SEANCE_MIN,
  type ReglesTeleconsultationDto, type ReglesTeleconsultationView,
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
    select: { id: true, libelle: true, prixGnf: true },
    orderBy: { libelle: 'asc' },
  });
}

const CHAMPS_REGLES = {
  proposee: true, idActe: true, dureeMinutes: true, delaiAnnulationHeures: true, remboursementTardifPourcent: true,
} as const;

async function reglesBrutes(idStructure: string) {
  const r = await prisma.reglesTeleconsultation.findUnique({
    where: { idStructure },
    select: CHAMPS_REGLES,
  });
  return r ?? {
    proposee: false, idActe: null, dureeMinutes: DUREE_SEANCE_DEFAUT,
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
  if (dto.idActe) {
    const acte = await prisma.acteTarife.findFirst({
      where: { id: dto.idActe, idStructure, actif: true, categorie: CATEGORIE_SEANCE },
      select: { id: true },
    });
    if (!acte) throw new ValidationError('Choisissez un acte de consultation actif de votre etablissement');
  }
  const delai = dto.delaiAnnulationHeures;
  if (!Number.isInteger(delai) || delai < 0 || delai > DELAI_ANNULATION_MAX_HEURES) {
    throw new ValidationError(`Le delai d annulation va de 0 a ${DELAI_ANNULATION_MAX_HEURES} heures`);
  }
  const pourcent = dto.remboursementTardifPourcent;
  if (!Number.isInteger(pourcent) || pourcent < 0 || pourcent > 100) {
    throw new ValidationError('La part remboursee va de 0 a 100 %');
  }
  // Proposer sans prix ferait une seance gratuite par oubli.
  if (dto.proposee && !dto.idActe) throw new ValidationError('Choisissez l acte facture pour une seance en ligne');

  const apres = {
    proposee: dto.proposee, idActe: dto.idActe ?? null, dureeMinutes: duree,
    delaiAnnulationHeures: delai, remboursementTardifPourcent: pourcent,
  };
  await prisma.$transaction(async (tx) => {
    const avant = await tx.reglesTeleconsultation.findUnique({
      where: { idStructure },
      select: CHAMPS_REGLES,
    });
    await tx.reglesTeleconsultation.upsert({
      where: { idStructure },
      create: { idStructure, ...apres, idModifiePar: idUtilisateur },
      update: { ...apres, idModifiePar: idUtilisateur },
    });
    await tx.journalAudit.create({
      data: {
        action: 'REGLAGE_TELECONSULTATION', ressource: 'regles_teleconsultation', idRessource: idStructure,
        idUtilisateur, metadonnees: { avant: avant ?? null, apres },
      },
    });
  });
  return lireReglesTeleconsultation(idUtilisateur);
}

/**
 * Les etablissements qui proposent la consultation en ligne, pour l'ecran du
 * patient. Une clinique dont l'acte a ete desactive ne la propose plus.
 */
export async function structuresProposant(): Promise<string[]> {
  const rows = await prisma.reglesTeleconsultation.findMany({
    where: { proposee: true, acte: { actif: true }, structure: { estActive: true } },
    select: { idStructure: true },
  });
  return rows.map((r) => r.idStructure);
}

/**
 * Refuse si la consultation en ligne n'est pas ouverte dans cet
 * etablissement ; sinon rend l'acte et la duree d'une seance.
 */
export async function exigerProposee(idStructure: string): Promise<{
  idActe: string; dureeMinutes: number; delaiAnnulationHeures: number; remboursementTardifPourcent: number;
}> {
  const { teleconsultation } = await getValeursParametres();
  if (!teleconsultation.ouverte) throw new ForbiddenError("La consultation en ligne n'est pas encore ouverte");
  const r = await prisma.reglesTeleconsultation.findUnique({
    where: { idStructure },
    select: { ...CHAMPS_REGLES, acte: { select: { actif: true } } },
  });
  if (!r?.proposee || !r.idActe || !r.acte?.actif) {
    throw new ConflictError("Cet etablissement ne propose pas la consultation en ligne");
  }
  return {
    idActe: r.idActe, dureeMinutes: r.dureeMinutes,
    delaiAnnulationHeures: r.delaiAnnulationHeures, remboursementTardifPourcent: r.remboursementTardifPourcent,
  };
}
