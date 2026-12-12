// Le profil de la structure (2026-12-05).
//
// **Une fiche par structure** : hopital, clinique, laboratoire, pharmacie,
// assurance. Son responsable y voit son nom, son logo, ses telephones, son
// adresse electronique et son adresse, et change ce qui le concerne.
//
// **Le responsable seul**, comme pour les couleurs et le logo
// (`estResponsable`) : l'administrateur de la structure, le titulaire de
// l'officine (meme par interim), l'assureur. Le reste de l'equipe n'y entre
// pas.
//
// **Le nom ne se change pas ici.** Il porte l'agrement et s'imprime sur les
// ordonnances et les factures : la plateforme seule le change. Le type, la
// prefecture et les numeros officiels non plus.
//
// 2026-12-12 : le numero d'urgence, joignable 24 h/24, pour les structures
// de soins seulement. Il est montre au patient de la structure qui signale un
// signe d'urgence avant une consultation en ligne. Une pharmacie, un
// laboratoire ou une assurance n'en ont pas.
//
// Chaque modification passe par le journal d'audit (middleware global, qui
// garde le corps de la requete) : qui a change quoi, et quand.
import type { ModifierProfilStructureDto, ProfilStructureView } from '@baobaoheath/shared-types';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { estResponsable, membre, structureDuMembre } from './apparence.service';

const SELECTION_PROFIL = {
  nom: true, type: true, prefecture: true, commune: true, quartier: true, adresse: true,
  telephone: true, telephone2: true, telephoneUrgence: true, email: true, photoUrl: true,
  rccm: true, numeroAgrementCreation: true, numeroAgrementExploitation: true,
} as const;

/** Les champs que le responsable peut changer, et eux seuls. */
const CHAMPS_MODIFIABLES = ['telephone', 'telephone2', 'telephoneUrgence', 'email', 'adresse', 'quartier', 'commune'] as const;

/** Les structures qui soignent : elles seules ont un numero d'urgence. */
export const TYPES_AVEC_URGENCE: readonly ProfilStructureView['type'][] = [
  'POSTE', 'CENTRE', 'HOPITAL_PREF', 'HOPITAL_REG', 'CHU', 'CLINIQUE',
];

/** La structure du responsable ; tout autre compte est refuse. */
async function structureDuResponsable(user: JwtPayload): Promise<string> {
  const m = await membre(user.userId);
  const idStructure = structureDuMembre(m);
  if (!idStructure) throw new NotFoundError("Ce compte n'est rattache a aucune structure.");
  if (!estResponsable(m)) {
    throw new ForbiddenError('Seul le responsable de la structure voit et change son profil.');
  }
  return idStructure;
}

type LigneProfil = {
  nom: string; type: ProfilStructureView['type']; prefecture: string;
  commune: string | null; quartier: string | null; adresse: string | null;
  telephone: string | null; telephone2: string | null; telephoneUrgence: string | null;
  email: string | null; photoUrl: string | null;
  rccm: string | null; numeroAgrementCreation: string | null; numeroAgrementExploitation: string | null;
};

function vue(s: LigneProfil): ProfilStructureView {
  const { photoUrl, ...reste } = s;
  return { ...reste, logoUrl: photoUrl ?? '' };
}

/** La fiche de sa structure. */
export async function profilStructure(user: JwtPayload): Promise<ProfilStructureView> {
  const id = await structureDuResponsable(user);
  const s = await prisma.structureSante.findUnique({ where: { id }, select: SELECTION_PROFIL });
  if (!s) throw new NotFoundError('Structure introuvable');
  return vue(s as LigneProfil);
}

/**
 * Changer les coordonnees de sa structure. Un champ absent n'est pas touche ;
 * nul l'efface. Le schema Zod a deja ecarte tout autre champ, le nom compris.
 */
export async function modifierProfilStructure(
  user: JwtPayload,
  dto: ModifierProfilStructureDto,
): Promise<ProfilStructureView> {
  const id = await structureDuResponsable(user);
  if (dto.telephoneUrgence) {
    const s = await prisma.structureSante.findUnique({ where: { id }, select: { type: true } });
    if (!s || !TYPES_AVEC_URGENCE.includes(s.type)) {
      throw new ValidationError("Seule une structure de soins a un numero d'urgence.");
    }
  }
  const data: Partial<Record<(typeof CHAMPS_MODIFIABLES)[number], string | null>> = {};
  for (const champ of CHAMPS_MODIFIABLES) {
    if (dto[champ] !== undefined) data[champ] = dto[champ] ?? null;
  }
  const s = await prisma.structureSante.update({ where: { id }, data, select: SELECTION_PROFIL });
  logger.info('[PROFIL_STRUCTURE] profil modifie', { idStructure: id, champs: Object.keys(data), parQui: user.userId });
  return vue(s as LigneProfil);
}
