// Le suivi du trajet sur la carte (EF-10-10, 2026-12-02).
//
// Pendant la livraison, le telephone du livreur envoie sa position toutes les
// vingt secondes environ ; le patient la voit sur une carte, avec la pharmacie
// et sa propre adresse.
//
// **Ce qu'on garde, et pas plus.** Seule la derniere position est conservee,
// sur la course : aucun historique du trajet. Elle n'est lue que pendant la
// livraison, et seulement par le patient de la commande ; elle est effacee des
// que la course quitte « en cours » (livree, ou echec signale). Une position
// de plus de dix minutes n'est plus montree : elle tromperait plus qu'elle
// n'aiderait.
import type { PositionLivreurDto, SuiviTrajetView } from '@baobaoheath/shared-types';
import { Role, StatutCourse } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/app-error';
import { lirePosition } from '../utils/coordonnees';
import type { JwtPayload } from '../types/auth.types';

/** Au-dela, la position n'est plus montree. */
export const POSITION_PERIMEE_MS = 10 * 60_000;

/** A mettre dans chaque ecriture qui fait quitter « en cours » a une course. */
export const EFFACER_POSITION_LIVREUR = {
  positionLivreurLat: null, positionLivreurLng: null, positionLivreurLe: null,
} as const;

/** Le livreur de la course envoie sa position, pendant la livraison seulement. */
export async function envoyerPosition(user: JwtPayload, idCourse: string, dto: PositionLivreurDto) {
  if (user.role !== Role.LIVREUR) throw new ForbiddenError('Reserve au livreur de la course');
  const course = await prisma.course.findUnique({
    where: { id: idCourse },
    select: { statut: true, livreur: { select: { idUtilisateur: true } } },
  });
  if (!course) throw new NotFoundError('Course non trouvee');
  if (course.livreur?.idUtilisateur !== user.userId) throw new ForbiddenError('Cette course ne vous est pas attribuee');
  if (course.statut !== StatutCourse.EN_COURS) throw new ConflictError('La livraison n est pas en cours');

  const maintenant = new Date();
  const { count } = await prisma.course.updateMany({
    where: { id: idCourse, statut: StatutCourse.EN_COURS },
    data: { positionLivreurLat: dto.latitude, positionLivreurLng: dto.longitude, positionLivreurLe: maintenant },
  });
  if (count !== 1) throw new ConflictError('La livraison n est plus en cours');
  return { enregistreeLe: maintenant.toISOString() };
}

/** Le patient suit sa livraison : le livreur, la pharmacie et son adresse. */
export async function suiviDeLaCourse(user: JwtPayload, idCourse: string, maintenant = new Date()): Promise<SuiviTrajetView> {
  const course = await prisma.course.findUnique({
    where: { id: idCourse },
    select: {
      id: true, statut: true,
      positionLivreurLat: true, positionLivreurLng: true, positionLivreurLe: true,
      livreur: { select: { utilisateur: { select: { prenom: true } } } },
      commande: {
        select: {
          livraisonSouhaiteeA: true,
          pharmacie: { select: { nom: true, latitude: true, longitude: true } },
          ordonnance: {
            select: { consultation: { select: { patient: { select: { idUtilisateur: true, position: true } } } } },
          },
        },
      },
    },
  });
  if (!course) throw new NotFoundError('Course non trouvee');
  const patient = course.commande.ordonnance.consultation?.patient;
  if (user.role !== Role.PATIENT || patient?.idUtilisateur !== user.userId) {
    throw new ForbiddenError('Cette livraison ne vous concerne pas');
  }

  const enCours = course.statut === StatutCourse.EN_COURS;
  const recente = !!course.positionLivreurLe
    && maintenant.getTime() - course.positionLivreurLe.getTime() <= POSITION_PERIMEE_MS;
  const position = enCours && recente && course.positionLivreurLat !== null && course.positionLivreurLng !== null
    ? { latitude: course.positionLivreurLat, longitude: course.positionLivreurLng, le: course.positionLivreurLe!.toISOString() }
    : null;
  const pharmacie = course.commande.pharmacie;
  const chezMoi = lirePosition(patient.position);

  return {
    idCourse: course.id,
    statut: course.statut,
    livreur: course.livreur?.utilisateur ? { prenom: course.livreur.utilisateur.prenom } : null,
    position,
    pharmacie: pharmacie && pharmacie.latitude !== null && pharmacie.longitude !== null
      ? { nom: pharmacie.nom, latitude: pharmacie.latitude, longitude: pharmacie.longitude }
      : null,
    destination: chezMoi,
    livraisonSouhaiteeA: course.commande.livraisonSouhaiteeA?.toISOString() ?? null,
  };
}
