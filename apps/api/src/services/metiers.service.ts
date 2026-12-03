// Les metiers propres a un etablissement (2026-12-04).
//
// **L'administrateur cree ses metiers** (« Secretaire medicale », « Major de
// service »...) sur un metier de base, et coche leurs permissions dans une
// liste fixe tenue par la plateforme (PERMISSIONS_METIER).
//
// **Les garde-fous, que l'administrateur ne contourne pas** :
//   - un metier ne coche que les permissions de son metier de base : il
//     restreint, il n'ajoute pas ; le compte garde le role de son metier de
//     base, donc tous les verrous existants restent en place ;
//   - le soin d'un soignant n'est pas dans la liste : il reste actif, et aucun
//     metier n'ouvre un dossier medical a qui n'est pas soignant ;
//   - l'argent ne va jamais a un soignant (la liste le dit, et on le verifie) ;
//   - un metier ne se supprime pas ; il ne se desactive pas tant que des
//     comptes actifs l'ont ;
//   - chaque creation et chaque modification va au journal, avec l'avant et
//     l'apres.
import {
  PERMISSIONS_METIER,
  ROLES_BASE_METIER,
  permissionsDuRole,
  type CodePermission,
  type CreerMetierDto,
  type MesPermissionsView,
  type MetierStructureView,
  type ModifierMetierDto,
  type RoleBaseMetier,
} from '@baobaoheath/shared-types';
import type { NextFunction, Response } from 'express';
import { Prisma, Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import type { AuthRequest } from '../middlewares/auth.middleware';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { rolesCreablesPour } from './admin-structure.service';

export const NOM_METIER_MAX = 60;
const net = (v: string) => v.replace(/\s+/g, ' ').trim();
const cle = (v: string) => net(v).toLocaleLowerCase('fr');
const ROLES_SOIGNANTS: readonly string[] = ['INFIRMIER', 'SAGE_FEMME', 'MEDECIN'];

async function etablissementDe(adminId: string) {
  const admin = await prisma.utilisateur.findUnique({
    where: { id: adminId },
    select: { role: true, idStructure: true, structure: { select: { type: true } } },
  });
  if (admin?.role !== Role.ADMIN_STRUCTURE || !admin.idStructure || !admin.structure) {
    throw new ForbiddenError('Reserve a l administrateur de l etablissement');
  }
  return { idStructure: admin.idStructure, type: admin.structure.type };
}

/** Les metiers de base que cet etablissement peut employer. */
export function rolesBasePour(type: Parameters<typeof rolesCreablesPour>[0]): RoleBaseMetier[] {
  const creables = rolesCreablesPour(type) as string[];
  return ROLES_BASE_METIER.filter((r) => creables.includes(r));
}

function nomValide(nom: string): string {
  const n = net(nom ?? '');
  if (n.length < 2) throw new ValidationError('Donnez un nom au metier (deux lettres au moins)');
  if (n.length > NOM_METIER_MAX) throw new ValidationError(`Un nom de metier tient en ${NOM_METIER_MAX} caracteres`);
  return n.charAt(0).toLocaleUpperCase('fr') + n.slice(1);
}

function descriptionValide(d: string | null | undefined): string | null {
  const n = net(d ?? '');
  if (n.length > 300) throw new ValidationError('Une description tient en 300 caracteres');
  return n || null;
}

/**
 * Les permissions cochees, verifiees : connues, permises par le metier de
 * base, jamais d'argent pour un soignant. Dans l'ordre de la liste.
 */
export function permissionsValides(roleBase: string, permissions: readonly string[]): CodePermission[] {
  const permises = new Set<string>(permissionsDuRole(roleBase));
  for (const p of permissions) {
    if (!PERMISSIONS_METIER.some((x) => x.code === p)) throw new ValidationError(`Permission inconnue : ${p}`);
    if (!permises.has(p)) throw new ValidationError(`Le metier de base ne permet pas : ${p}`);
    const def = PERMISSIONS_METIER.find((x) => x.code === p)!;
    if (def.argent && ROLES_SOIGNANTS.includes(roleBase)) throw new ValidationError('Un soignant ne recoit aucune permission d argent');
  }
  const cochees = new Set(permissions);
  return PERMISSIONS_METIER.map((p) => p.code).filter((c) => cochees.has(c));
}

const SELECT = {
  id: true, nom: true, description: true, roleBase: true, permissions: true, actif: true,
  _count: { select: { utilisateurs: { where: { estActif: true, supprimeLe: null } } } },
} as const;

function vue(m: Prisma.MetierStructureGetPayload<{ select: typeof SELECT }>): MetierStructureView {
  return {
    id: m.id, nom: m.nom, description: m.description, roleBase: m.roleBase as RoleBaseMetier,
    permissions: m.permissions as CodePermission[], actif: m.actif, nombrePersonnes: m._count.utilisateurs,
  };
}

function doublon(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
}

export async function listerMetiers(adminId: string): Promise<{ metiers: MetierStructureView[]; rolesBase: RoleBaseMetier[] }> {
  const { idStructure, type } = await etablissementDe(adminId);
  const metiers = await prisma.metierStructure.findMany({ where: { idStructure }, select: SELECT, orderBy: [{ actif: 'desc' }, { nom: 'asc' }] });
  return { metiers: metiers.map(vue), rolesBase: rolesBasePour(type) };
}

export async function creerMetier(adminId: string, dto: CreerMetierDto): Promise<MetierStructureView> {
  const { idStructure, type } = await etablissementDe(adminId);
  if (!rolesBasePour(type).includes(dto.roleBase)) throw new ValidationError("Ce metier de base n'existe pas dans votre type de structure");
  const nom = nomValide(dto.nom);
  const permissions = permissionsValides(dto.roleBase, dto.permissions ?? []);
  try {
    return await prisma.$transaction(async (tx) => {
      const m = await tx.metierStructure.create({
        data: { idStructure, nom, nomCle: cle(nom), description: descriptionValide(dto.description), roleBase: dto.roleBase, permissions, idCreePar: adminId },
        select: SELECT,
      });
      await tx.journalAudit.create({
        data: { action: 'METIER_CREE', ressource: 'metiers', idRessource: m.id, idUtilisateur: adminId, metadonnees: { apres: { nom, roleBase: dto.roleBase, permissions } } },
      });
      logger.info('[METIERS] metier cree', { idStructure, parQui: adminId });
      return vue(m);
    });
  } catch (e) {
    if (doublon(e)) throw new ConflictError(`Le metier « ${nom} » existe deja`);
    throw e;
  }
}

/**
 * Renommer, changer les permissions, desactiver ou reactiver. Une nouvelle
 * liste de permissions s'applique aussitot a tous les comptes du metier.
 */
export async function modifierMetier(adminId: string, id: string, dto: ModifierMetierDto): Promise<MetierStructureView> {
  const { idStructure } = await etablissementDe(adminId);
  const avant = await prisma.metierStructure.findFirst({ where: { id, idStructure }, select: SELECT });
  if (!avant) throw new NotFoundError('Metier introuvable dans votre etablissement');
  const data: Prisma.MetierStructureUpdateInput = {};
  if (dto.nom !== undefined) { data.nom = nomValide(dto.nom); data.nomCle = cle(data.nom); }
  if (dto.description !== undefined) data.description = descriptionValide(dto.description);
  if (dto.permissions !== undefined) data.permissions = permissionsValides(avant.roleBase, dto.permissions);
  if (dto.actif !== undefined) {
    if (dto.actif === false && avant._count.utilisateurs > 0) {
      throw new ConflictError(`${avant._count.utilisateurs} compte(s) actif(s) ont ce metier : changez-les d abord de metier`);
    }
    data.actif = dto.actif;
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const m = await tx.metierStructure.update({ where: { id }, data, select: SELECT });
      await tx.journalAudit.create({
        data: {
          action: 'METIER_MODIFIE', ressource: 'metiers', idRessource: id, idUtilisateur: adminId,
          metadonnees: {
            avant: { nom: avant.nom, permissions: avant.permissions, actif: avant.actif },
            apres: { nom: m.nom, permissions: m.permissions, actif: m.actif },
            comptesTouches: avant._count.utilisateurs,
          },
        },
      });
      logger.info('[METIERS] metier modifie', { id, comptesTouches: avant._count.utilisateurs, parQui: adminId });
      return vue(m);
    });
  } catch (e) {
    if (doublon(e)) throw new ConflictError(`Le metier « ${String(data.nom)} » existe deja`);
    throw e;
  }
}

// ── Ce que peut le compte connecte ─────────────────────────────────

/** Le metier du compte et ses permissions ; `permissions` null : pas de metier, tout son role. */
export async function mesPermissions(idUtilisateur: string): Promise<MesPermissionsView> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: idUtilisateur },
    select: { metier: { select: { id: true, nom: true, permissions: true } } },
  });
  if (!u?.metier) return { metier: null, permissions: null };
  return { metier: { id: u.metier.id, nom: u.metier.nom }, permissions: u.metier.permissions as CodePermission[] };
}

/**
 * Le compte peut-il faire cela ? Un metier ne gouverne que les permissions de
 * son metier de base : une route d'accueil qu'un medecin emprunte aussi ne
 * le bloque pas. Sans metier, son role decide seul (les gardes de route).
 */
export async function aLaPermission(idUtilisateur: string, role: string, code: CodePermission): Promise<boolean> {
  const def = PERMISSIONS_METIER.find((p) => p.code === code);
  if (!def || !(def.roles as readonly string[]).includes(role)) return true;
  const { permissions } = await mesPermissions(idUtilisateur);
  return permissions === null || permissions.includes(code);
}

/**
 * La garde de route. Elle ne fait que **restreindre** : un compte sans metier
 * passe (son role a deja ete verifie par `requireRole`) ; un compte avec un
 * metier passe si son metier a coche cette permission. Lue a chaque requete :
 * un changement de l'administrateur s'applique aussitot.
 */
export function exigerPermission(code: CodePermission) {
  return (req: AuthRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) { next(new ForbiddenError('Non authentifie')); return; }
    aLaPermission(req.user.userId, req.user.role, code)
      .then((ok) => next(ok ? undefined : new ForbiddenError('Votre metier ne permet pas cette action : voyez l administrateur de votre etablissement')))
      .catch(next);
  };
}
