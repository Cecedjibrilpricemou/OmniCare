// services/responsable-structure.ts — le responsable d'une structure et son
// personnel (lot C des parametres, 2026-12-15).
//
// Le responsable : l'administrateur d'un etablissement, le titulaire d'une
// officine (ou l'adjoint qui le remplace), l'assureur. **Sa structure est
// toujours celle de son compte**, jamais un parametre de la requete.
//
// Son personnel : les comptes rattaches a sa structure, directement ou par
// leur profil de medecin, de pharmacien ou d'agent de sante. Ni les patients,
// ni l'administration de la plateforme.
import type { Prisma } from '../config/generated/client/client';
import type { JwtPayload } from '../types/auth.types';
import { ForbiddenError } from '../utils/app-error';
import { estResponsable, membre, structureDuMembre } from './apparence.service';

/** La structure du responsable ; refus pour tout autre compte. */
export async function structureDuResponsable(user: JwtPayload): Promise<string> {
  const m = await membre(user.userId);
  const idStructure = structureDuMembre(m);
  if (!idStructure || !estResponsable(m)) {
    throw new ForbiddenError('Réservé au responsable de la structure');
  }
  return idStructure;
}

/** Le filtre des comptes du personnel d'une structure. */
export function personnelDe(idStructure: string): Prisma.UtilisateurWhereInput {
  return {
    role: { notIn: ['PATIENT', 'SUPER_ADMIN', 'ADMIN_NATIONAL', 'ADMIN_REGIONAL'] },
    OR: [
      { idStructure },
      { medecinProfile: { idStructure } },
      { pharmacienProfile: { idStructure } },
      { ascProfile: { idStructure } },
    ],
  };
}
