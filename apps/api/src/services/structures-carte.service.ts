// La carte des lieux de soins (EF-11-01, 2026-12-02) : cliniques, laboratoires,
// hopitaux et centres de sante.
//
// **Publique, comme la carte des pharmacies** : elle ne sert que ce qu'une
// structure affiche deja a sa porte (nom, adresse, telephone, horaires). Seules
// les structures inscrites, actives et non supprimees y figurent.
//
// Les horaires (2026-12-02) se saisissent comme ceux des pharmacies, par
// l'administrateur de la structure (page « Horaires d'ouverture »).
//
// La position est posee par l'administrateur de la structure (page « Ma
// position »), ou par l'administrateur de la plateforme (« Situer »).
import type { DefinirPositionDto, HorairesOfficineView, PositionOfficineView, StructureCarteView } from '@baobaoheath/shared-types';
import { Prisma, Role, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ForbiddenError, ValidationError } from '../utils/app-error';
import { etatOuverture, horairesDepuisLaBase, joursInvalides } from '../utils/horaires';
import type { Horaires } from '../utils/horaires';

/**
 * Les types montres sur la carte : tout lieu de soins, sauf les pharmacies
 * (leur propre carte) et les assurances. Hopitaux et centres le 2026-12-02.
 */
export const TYPES_CARTE: TypeStructure[] = [
  TypeStructure.CLINIQUE, TypeStructure.LABORATOIRE,
  TypeStructure.POSTE, TypeStructure.CENTRE, TypeStructure.HOPITAL_PREF, TypeStructure.HOPITAL_REG, TypeStructure.CHU,
];

/** Assez pour tout le pays aujourd'hui ; une borne, pour ne jamais tout servir. */
const MAX_CARTE = 1000;

/** Les lieux de soins a montrer, positionnes ou non (la liste montre aussi les seconds). */
export async function listerStructuresCarte(): Promise<StructureCarteView[]> {
  const structures = await prisma.structureSante.findMany({
    where: { type: { in: TYPES_CARTE }, estActive: true, supprimeeLe: null },
    select: {
      id: true, nom: true, type: true, adresse: true, commune: true, quartier: true,
      telephone: true, telephone2: true, email: true, latitude: true, longitude: true, horaires: true,
    },
    orderBy: { nom: 'asc' },
    take: MAX_CARTE,
  });
  return structures.map((s) => ({
    id: s.id,
    nom: s.nom,
    type: s.type as StructureCarteView['type'],
    adresse: s.adresse,
    commune: s.commune,
    quartier: s.quartier,
    telephone: s.telephone,
    telephone2: s.telephone2,
    email: s.email,
    latitude: s.latitude,
    longitude: s.longitude,
    ouverture: etatOuverture(horairesDepuisLaBase(s.horaires)),
  }));
}

const SELECTION_POSITION = { nom: true, adresse: true, commune: true, latitude: true, longitude: true } as const;

async function structureDeLAdmin(idUtilisateur: string): Promise<string> {
  const admin = await prisma.utilisateur.findUnique({
    where: { id: idUtilisateur },
    select: { role: true, idStructure: true, structure: { select: { type: true } } },
  });
  if (admin?.role !== Role.ADMIN_STRUCTURE || !admin.idStructure || !admin.structure) {
    throw new ForbiddenError('Aucune structure assignee');
  }
  // Une pharmacie a sa propre page, tenue par son titulaire.
  if (admin.structure.type === TypeStructure.PHARMACIE) {
    throw new ForbiddenError('La position d une pharmacie se pose depuis son espace pharmacie');
  }
  return admin.idStructure;
}

/** Ce que la structure declare d'elle-meme, position comprise. */
export async function positionDeMaStructure(idUtilisateur: string): Promise<PositionOfficineView> {
  const id = await structureDeLAdmin(idUtilisateur);
  return prisma.structureSante.findUniqueOrThrow({ where: { id }, select: SELECTION_POSITION });
}

/** L'administrateur de la structure la pose sur la carte, ou l'en retire. */
export async function definirPositionDeMaStructure(idUtilisateur: string, dto: DefinirPositionDto): Promise<PositionOfficineView> {
  const id = await structureDeLAdmin(idUtilisateur);
  // Les deux ensemble ou aucune : le schema l'a deja refuse, on protege le
  // service appele directement.
  if ((dto.latitude === null) !== (dto.longitude === null)) {
    throw new ValidationError('La latitude et la longitude vont ensemble : les deux, ou aucune.');
  }
  return prisma.structureSante.update({
    where: { id },
    data: { latitude: dto.latitude, longitude: dto.longitude },
    select: SELECTION_POSITION,
  });
}

/** Les horaires que la structure annonce, et ce qu'ils disent maintenant. */
export async function horairesDeMaStructure(idUtilisateur: string): Promise<HorairesOfficineView> {
  const id = await structureDeLAdmin(idUtilisateur);
  const structure = await prisma.structureSante.findUniqueOrThrow({ where: { id }, select: { horaires: true } });
  const horaires = horairesDepuisLaBase(structure.horaires);
  return { horaires, etat: etatOuverture(horaires) };
}

/**
 * L'administrateur enregistre ses horaires. Annoncer au public qu'on est
 * ouvert engage l'etablissement : un patient se deplace sur cette foi.
 */
export async function definirHorairesDeMaStructure(idUtilisateur: string, dto: { horaires: Horaires }): Promise<HorairesOfficineView> {
  const id = await structureDeLAdmin(idUtilisateur);
  const fautifs = joursInvalides(dto.horaires);
  if (fautifs.length > 0) {
    // Une fermeture avant l'ouverture afficherait la structure close toute la
    // journee, sans que personne comprenne pourquoi.
    throw new ValidationError("L'heure de fermeture doit suivre l'heure d'ouverture (jours : " + fautifs.join(', ') + ')');
  }
  const structure = await prisma.structureSante.update({
    where: { id },
    // Deja valides par le schema Zod et par `joursInvalides`.
    data: { horaires: dto.horaires as unknown as Prisma.InputJsonObject },
    select: { horaires: true },
  });
  const horaires = horairesDepuisLaBase(structure.horaires);
  return { horaires, etat: etatOuverture(horaires) };
}
