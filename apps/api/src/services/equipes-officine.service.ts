// services/equipes-officine.service.ts — les equipes de jour et de nuit d'une
// pharmacie (2026-12-05).
//
// Les heures sont celles de la table des equipes (lot 8b), par structure :
// 7 h et 19 h sans reglage, heure de Conakry (UTC). C'est le titulaire qui
// les fixe, que sa pharmacie soit independante ou rattachee a une clinique
// (decision du 2026-12-13) ; l'administrateur de la clinique les lit
// seulement. Chaque changement va au journal d'audit, avec les heures
// d'avant et d'apres.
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

// ── Cote pharmacie ──────────────────────────────────────────────────────

export async function lireEquipesOfficine(user: JwtPayload, maintenant = new Date()): Promise<EquipesOfficineView> {
  const idStructure = await officineDe(user.userId);
  const [h, titulaire] = await Promise.all([heuresDe(idStructure), estTitulaire(user.userId)]);
  return { ...vueEquipes(h, maintenant), modifiable: titulaire };
}

export async function enregistrerEquipesOfficine(user: JwtPayload, dto: EquipesSoinsDto): Promise<EquipesOfficineView> {
  const idStructure = await officineDe(user.userId);
  if (!(await estTitulaire(user.userId))) throw new ForbiddenError('Reserve au titulaire de la pharmacie');
  const apres = verifierHeures(dto);
  const avant = await heuresDe(idStructure);
  await prisma.equipesSoins.upsert({
    where: { idStructure },
    create: { idStructure, ...apres, idModifiePar: user.userId },
    update: { ...apres, idModifiePar: user.userId },
  });
  await prisma.journalAudit.create({
    data: {
      action: 'EQUIPES_PHARMACIE_MODIFIEES', ressource: 'equipes_soins', idRessource: idStructure, idUtilisateur: user.userId,
      metadonnees: { avant: { ...avant }, apres: { ...apres } },
    },
  });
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

/** Les heures d'une pharmacie de la clinique, en lecture : c'est son titulaire qui les fixe. */
export async function lireEquipesPharmacieClinique(user: JwtPayload, idPharmacie: string, maintenant = new Date()): Promise<EquipesOfficineView> {
  const id = await pharmacieDeLaClinique(user, idPharmacie);
  return { ...vueEquipes(await heuresDe(id), maintenant), modifiable: false };
}
