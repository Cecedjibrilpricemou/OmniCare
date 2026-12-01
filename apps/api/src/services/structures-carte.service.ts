// La carte des cliniques et des laboratoires (EF-11-01, 2026-12-02).
//
// **Publique, comme la carte des pharmacies** : elle ne sert que ce qu'une
// structure affiche deja a sa porte (nom, adresse, telephone, horaires). Seules
// les structures inscrites, actives et non supprimees y figurent.
//
// La position est posee par l'administrateur de la structure (page « Ma
// position »), ou par l'administrateur de la plateforme (« Situer »).
import type { DefinirPositionDto, PositionOfficineView, StructureCarteView } from '@baobaoheath/shared-types';
import { Role, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ForbiddenError, ValidationError } from '../utils/app-error';
import { etatOuverture, horairesDepuisLaBase } from '../utils/horaires';

/** Les types montres sur la carte. Les hopitaux et centres viendront plus tard. */
export const TYPES_CARTE: TypeStructure[] = [TypeStructure.CLINIQUE, TypeStructure.LABORATOIRE];

/** Assez pour tout le pays aujourd'hui ; une borne, pour ne jamais tout servir. */
const MAX_CARTE = 1000;

/** Les cliniques et laboratoires a montrer, positionnes ou non (la liste montre aussi les seconds). */
export async function listerStructuresCarte(): Promise<StructureCarteView[]> {
  const structures = await prisma.structureSante.findMany({
    where: { type: { in: TYPES_CARTE }, estActive: true, supprimeeLe: null },
    select: {
      id: true, nom: true, type: true, adresse: true, commune: true, quartier: true,
      telephone: true, latitude: true, longitude: true, horaires: true,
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
