// services/equipes-officine.service.ts — les equipes de jour et de nuit d'une
// pharmacie (2026-12-05).
//
// Les heures sont celles de la table des equipes (lot 8b), par structure :
// 7 h et 19 h sans reglage, heure de Conakry (UTC). Qui les fixe :
//   - le titulaire, pour une officine independante ;
//   - l'administrateur de la clinique, pour une pharmacie qui lui est
//     rattachee (idStructureParente) ; son titulaire les lit seulement.
// Une vente appartient a l'equipe de l'heure ou elle est faite.
import { Role, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import type { EquipesOfficineView, EquipesSoinsDto } from '@baobaoheath/shared-types';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { heuresDe, vueEquipes, type Heures } from './gardes.service';
import { estTitulaire, officineDe } from './vente.service';

function verifierHeures(dto: EquipesSoinsDto): Heures {
  if (!(dto.debutJour < dto.debutNuit)) throw new ValidationError("L'equipe de jour commence avant celle de nuit");
  return { debutJour: dto.debutJour, debutNuit: dto.debutNuit };
}

async function enregistrer(idStructure: string, h: Heures, idAuteur: string): Promise<void> {
  await prisma.equipesSoins.upsert({
    where: { idStructure },
    create: { idStructure, ...h, idModifiePar: idAuteur },
    update: { ...h, idModifiePar: idAuteur },
  });
}

async function parenteDe(idStructure: string): Promise<string | null> {
  const s = await prisma.structureSante.findUnique({ where: { id: idStructure }, select: { idStructureParente: true } });
  return s?.idStructureParente ?? null;
}

// ── Cote pharmacie ──────────────────────────────────────────────────────

export async function lireEquipesOfficine(user: JwtPayload, maintenant = new Date()): Promise<EquipesOfficineView> {
  const idStructure = await officineDe(user.userId);
  const [h, parente, titulaire] = await Promise.all([heuresDe(idStructure), parenteDe(idStructure), estTitulaire(user.userId)]);
  return { ...vueEquipes(h, maintenant), regleesParLaClinique: parente !== null, modifiable: titulaire && parente === null };
}

export async function enregistrerEquipesOfficine(user: JwtPayload, dto: EquipesSoinsDto): Promise<EquipesOfficineView> {
  const idStructure = await officineDe(user.userId);
  if (!(await estTitulaire(user.userId))) throw new ForbiddenError('Reserve au titulaire de la pharmacie');
  if ((await parenteDe(idStructure)) !== null) {
    throw new ForbiddenError("Les heures des equipes de cette pharmacie sont fixees par l'administrateur de la clinique");
  }
  await enregistrer(idStructure, verifierHeures(dto), user.userId);
  return lireEquipesOfficine(user);
}

// ── Cote clinique : ses pharmacies rattachees ───────────────────────────

/** La pharmacie, si elle est rattachee a l'etablissement de cet administrateur ; sinon introuvable. */
export async function pharmacieDeLaClinique(user: JwtPayload, idPharmacie: string): Promise<string> {
  if (user.role !== Role.ADMIN_STRUCTURE) throw new ForbiddenError("Reserve a l'administrateur de l'etablissement");
  const admin = await prisma.utilisateur.findUnique({ where: { id: user.userId }, select: { idStructure: true } });
  if (!admin?.idStructure) throw new ForbiddenError('Aucun etablissement rattache a votre compte');
  const p = await prisma.structureSante.findFirst({
    where: { id: idPharmacie, idStructureParente: admin.idStructure, type: TypeStructure.PHARMACIE },
    select: { id: true },
  });
  if (!p) throw new NotFoundError('Pharmacie introuvable');
  return p.id;
}

export async function lireEquipesPharmacieClinique(user: JwtPayload, idPharmacie: string, maintenant = new Date()): Promise<EquipesOfficineView> {
  const id = await pharmacieDeLaClinique(user, idPharmacie);
  return { ...vueEquipes(await heuresDe(id), maintenant), regleesParLaClinique: true, modifiable: true };
}

export async function enregistrerEquipesPharmacieClinique(user: JwtPayload, idPharmacie: string, dto: EquipesSoinsDto): Promise<EquipesOfficineView> {
  const id = await pharmacieDeLaClinique(user, idPharmacie);
  await enregistrer(id, verifierHeures(dto), user.userId);
  return lireEquipesPharmacieClinique(user, id);
}
