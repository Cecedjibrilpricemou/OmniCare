// Les delegations de l'administrateur (lot M-b, 2026-12-05).
//
// **Qui gere la structure.** L'administrateur, toujours. Et un compte dont le
// metier a recu la delegation - voir les finances, gerer les tarifs, gerer les
// chambres -, seulement sur les metiers de base accueil et caissier, jamais un
// soignant (decision du 2026-12-04 : l'argent et le soin restent separes).
//
// La gestion des comptes et des metiers ne se delegue jamais : elle ne passe
// pas par ici.
import type { CodePermission } from '@baobaoheath/shared-types';
import { Role, TypeStructure } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { ForbiddenError } from '../utils/app-error';

/** Les metiers de base qui peuvent recevoir une delegation. */
export const ROLES_DELEGATAIRES: readonly Role[] = [Role.AGENT_ACCUEIL, Role.CAISSIER];

export interface StructureGeree {
  idStructure: string;
  type: TypeStructure;
  /** Vrai quand c'est un metier delegue, pas l'administrateur. */
  delegue: boolean;
}

/** La structure que l'appelant gere pour cette delegation, ou un refus. */
export async function structureGeree(idUtilisateur: string, delegation: CodePermission): Promise<StructureGeree> {
  const u = await prisma.utilisateur.findUnique({
    where: { id: idUtilisateur },
    select: { role: true, idStructure: true, structure: { select: { type: true } }, metier: { select: { permissions: true, actif: true } } },
  });
  if (!u?.idStructure || !u.structure) throw new ForbiddenError('Reserve a l administrateur de l etablissement');
  if (u.role === Role.ADMIN_STRUCTURE) return { idStructure: u.idStructure, type: u.structure.type, delegue: false };
  if (ROLES_DELEGATAIRES.includes(u.role) && u.metier?.actif && u.metier.permissions.includes(delegation)) {
    return { idStructure: u.idStructure, type: u.structure.type, delegue: true };
  }
  throw new ForbiddenError('Reserve a l administrateur de l etablissement, ou a un metier qui en a recu la delegation');
}
