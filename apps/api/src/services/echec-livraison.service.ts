// L'echec d'une livraison (EF-10-08, 2026-12-01).
//
// Le livreur n'a pas pu remettre le colis : client absent, injoignable,
// refus, adresse introuvable. Il le signale avec un motif ; la pharmacie et
// le patient sont prevenus. Le colis est encore chez le livreur.
//
// La pharmacie decide, apres avoir joint le patient :
//   - **nouvelle tentative** : le meme livreur repart avec le colis ;
//   - **retour a la pharmacie** : le livreur rapporte le colis, la pharmacie
//     le constate, et la commande passe au retrait — le patient vient la
//     chercher. Les medicaments sont deja payes ; le transport se regle au
//     livreur, hors plateforme.
import { ModeRemise, MotifEchecLivraison, Role, StatutCommande, StatutCourse } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { notifierSansBloquer } from './notification.service';
import { assertTransitionCourse } from './course.service';
import type { JwtPayload } from '../types/auth.types';
import { EFFACER_POSITION_LIVREUR } from './suivi-trajet.service';
import type { EchecLivraisonDto } from '@baobaoheath/shared-types';

const LIBELLE_MOTIF: Record<MotifEchecLivraison, string> = {
  ABSENT: 'client absent',
  INJOIGNABLE: 'client injoignable',
  REFUS: 'colis refuse',
  ADRESSE_INTROUVABLE: 'adresse introuvable',
  AUTRE: 'autre raison',
};

const SELECTION = {
  id: true, numero: true, statut: true, tentatives: true, idLivreur: true,
  livreur: { select: { idUtilisateur: true } },
  commande: {
    select: {
      id: true, numero: true, idPharmacie: true, statut: true,
      ordonnance: { select: { consultation: { select: { patient: { select: { idUtilisateur: true } } } } } },
    },
  },
} as const;

async function lire(idCourse: string) {
  const c = await prisma.course.findUnique({ where: { id: idCourse }, select: SELECTION });
  if (!c) throw new NotFoundError('Course non trouvee');
  return c;
}
type Course = Awaited<ReturnType<typeof lire>>;

async function pharmaciensDe(idPharmacie: string | null): Promise<string[]> {
  if (!idPharmacie) return [];
  const agents = await prisma.utilisateur.findMany({
    where: { idStructure: idPharmacie, role: Role.PHARMACIEN, estActif: true },
    select: { id: true },
  });
  return agents.map((a) => a.id);
}

async function prevenir(ids: (string | null | undefined)[], titre: string, contenu: string, lienAction: string, metadonnees: Record<string, unknown>, type: 'LIVRAISON_ECHEC' | 'LIVRAISON_SUITE') {
  await Promise.all(ids.filter((id): id is string => !!id).map((idUtilisateur) =>
    notifierSansBloquer({ idUtilisateur, type, titre, contenu, lienAction, metadonnees })));
}

async function exigerPharmacieDe(user: JwtPayload, course: Course) {
  if (user.role !== Role.PHARMACIEN) throw new ForbiddenError('Reserve a la pharmacie');
  const agent = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!agent?.idStructure || agent.idStructure !== course.commande.idPharmacie) {
    throw new ForbiddenError('Cette course ne concerne pas votre pharmacie');
  }
}

/** Le livreur signale qu'il n'a pas pu remettre le colis. */
export async function signalerEchec(user: JwtPayload, idCourse: string, dto: EchecLivraisonDto) {
  if (user.role !== Role.LIVREUR) throw new ForbiddenError('Reserve au livreur de la course');
  const detail = dto.detail?.trim() || null;
  if (dto.motif === 'AUTRE' && (detail?.length ?? 0) < 5) {
    throw new ValidationError('Precisez ce qui s est passe');
  }
  const course = await lire(idCourse);
  if (course.livreur?.idUtilisateur !== user.userId) throw new ForbiddenError('Cette course ne vous est pas attribuee');
  assertTransitionCourse(course.statut, StatutCourse.ECHEC_LIVRAISON);

  const { count } = await prisma.course.updateMany({
    where: { id: idCourse, statut: StatutCourse.EN_COURS },
    data: { statut: StatutCourse.ECHEC_LIVRAISON, echecLe: new Date(), motifEchec: dto.motif, detailEchec: detail, ...EFFACER_POSITION_LIVREUR },
  });
  if (count !== 1) throw new ConflictError('La course a change avant le signalement');

  const raison = LIBELLE_MOTIF[dto.motif] + (detail ? ` : ${detail}` : '');
  await prevenir(await pharmaciensDe(course.commande.idPharmacie), 'Livraison non aboutie',
    `Commande ${course.commande.numero} : ${raison}. Le livreur a encore le colis : choisissez une nouvelle tentative ou le retour a la pharmacie.`,
    '/pharmacien/commandes', { idCourse, idCommande: course.commande.id }, 'LIVRAISON_ECHEC');
  await prevenir([course.commande.ordonnance.consultation?.patient.idUtilisateur], 'Livraison non aboutie',
    `Le livreur n'a pas pu vous remettre la commande ${course.commande.numero} (${LIBELLE_MOTIF[dto.motif]}). La pharmacie va vous contacter.`,
    '/patient/commandes', { idCourse, idCommande: course.commande.id }, 'LIVRAISON_ECHEC');
  logger.info('[LIVRAISON] echec signale', { idCourse, motif: dto.motif });
  return { idCourse, statut: StatutCourse.ECHEC_LIVRAISON };
}

/** La pharmacie relance : le meme livreur repart avec le colis. */
export async function nouvelleTentative(user: JwtPayload, idCourse: string) {
  const course = await lire(idCourse);
  await exigerPharmacieDe(user, course);
  assertTransitionCourse(course.statut, StatutCourse.EN_COURS);

  const { count } = await prisma.course.updateMany({
    where: { id: idCourse, statut: StatutCourse.ECHEC_LIVRAISON },
    data: { statut: StatutCourse.EN_COURS, tentatives: { increment: 1 } },
  });
  if (count !== 1) throw new ConflictError('La course a change avant la relance');

  await prevenir([course.livreur?.idUtilisateur], 'Nouvelle tentative de livraison',
    `La pharmacie demande une nouvelle tentative pour la course ${course.numero}.`,
    '/livreur/courses', { idCourse }, 'LIVRAISON_SUITE');
  await prevenir([course.commande.ordonnance.consultation?.patient.idUtilisateur], 'Votre commande repart',
    `Le livreur repart vous livrer la commande ${course.commande.numero}.`,
    '/patient/commandes', { idCourse, idCommande: course.commande.id }, 'LIVRAISON_SUITE');
  logger.info('[LIVRAISON] nouvelle tentative', { idCourse, parQui: user.userId });
  return { idCourse, statut: StatutCourse.EN_COURS, tentatives: course.tentatives + 1 };
}

/**
 * Le colis est revenu a la pharmacie. La commande passe au retrait : le
 * patient vient la chercher, avec son ordonnance s'il le faut.
 */
export async function retourALaPharmacie(user: JwtPayload, idCourse: string) {
  const course = await lire(idCourse);
  await exigerPharmacieDe(user, course);
  assertTransitionCourse(course.statut, StatutCourse.RETOURNEE);

  await prisma.$transaction(async (tx) => {
    const maj = await tx.course.updateMany({
      where: { id: idCourse, statut: StatutCourse.ECHEC_LIVRAISON },
      // Le bon de remise ne sert plus : le colis n'est plus chez le livreur.
      data: { statut: StatutCourse.RETOURNEE, retourneeLe: new Date(), jetonRemiseHash: null, codeRemiseHash: null },
    });
    if (maj.count !== 1) throw new ConflictError('La course a change avant le retour');
    const cmd = await tx.commande.updateMany({
      where: { id: course.commande.id, statut: StatutCommande.RETIREE },
      data: { statut: StatutCommande.PRETE_POUR_RETRAIT, modeRemise: ModeRemise.RETRAIT_PHARMACIE },
    });
    if (cmd.count !== 1) throw new ConflictError('La commande ne peut pas revenir au retrait dans son etat actuel');
  });

  await prevenir([course.commande.ordonnance.consultation?.patient.idUtilisateur], 'Votre commande vous attend a la pharmacie',
    `La commande ${course.commande.numero} est revenue a la pharmacie : venez la chercher. Elle est deja payee.`,
    '/patient/commandes', { idCourse, idCommande: course.commande.id }, 'LIVRAISON_SUITE');
  await prevenir([course.livreur?.idUtilisateur], 'Course terminee',
    `La pharmacie a bien recu le colis de la course ${course.numero}.`,
    '/livreur/courses', { idCourse }, 'LIVRAISON_SUITE');
  logger.info('[LIVRAISON] colis revenu a la pharmacie', { idCourse, parQui: user.userId });
  return { idCourse, statut: StatutCourse.RETOURNEE };
}
