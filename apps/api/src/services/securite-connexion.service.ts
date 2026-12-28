// Securite (2026-12-28) : le code d'application pour les admins de structure.
//
// Super admin, admin national et admin regional l'ont toujours (S1d). Le
// super admin peut l'exiger aussi des admins de structure, d'un seul
// interrupteur dans Parametres > Securite :
//   - active : a sa connexion suivante, chaque admin de structure recoit une
//     derniere fois le code par courriel, puis met en place l'application
//     (QR code, codes de secours) ;
//   - les sessions ouvertes avant l'activation restent ouvertes jusqu'a leur
//     fin normale ;
//   - desactive : retour au code par courriel, meme pour qui avait mis
//     l'application en place.
// Le changement se confirme par le mot de passe et le code du super admin.
import {
  exigeCodeApplication, ROLE_CODE_APPLICATION_SUR_DEMANDE,
  type ModifierSecuriteConnexionDto, type SecuriteConnexionView,
} from '@baobaoheath/shared-types';
import type { Prisma } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { cacheDel, withCache } from '../utils/cache';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { verifyPassword } from '../utils/password.utils';
import { verifierSecondFacteur } from './code-application.service';

/** Une ligne a part des parametres generaux : le PUT /parametres ne la touche pas. */
export const ID_SECURITE_CONNEXION = 'securite-connexion';
const CACHE_KEY = 'parametres:securite-connexion';
const CACHE_TTL_SECONDES = 60;

interface Reglage {
  codeApplicationStructures: boolean;
  /** ISO : le moment de l'activation. */
  depuis: string | null;
}

const PAR_DEFAUT: Reglage = { codeApplicationStructures: false, depuis: null };

function lireValeurs(valeurs: unknown): Reglage {
  if (typeof valeurs !== 'object' || valeurs === null) return PAR_DEFAUT;
  const v = valeurs as Record<string, unknown>;
  return {
    codeApplicationStructures: v['codeApplicationStructures'] === true,
    depuis: typeof v['depuis'] === 'string' ? v['depuis'] : null,
  };
}

export async function lireReglageSecurite(): Promise<Reglage> {
  return withCache(CACHE_KEY, CACHE_TTL_SECONDES, async () => {
    const ligne = await prisma.parametresSysteme.findUnique({ where: { id: ID_SECURITE_CONNEXION } });
    return lireValeurs(ligne?.valeurs);
  });
}

/**
 * Le compte doit-il passer par le code d'application ? `ouverteLe` : la
 * session en cours ; ouverte avant l'activation, elle n'est pas arretee.
 * Sans `ouverteLe` (une connexion qui commence), la regle s'applique.
 */
export async function codeApplicationExige(role: string, ouverteLe?: Date): Promise<boolean> {
  if (exigeCodeApplication(role)) return true;
  if (role !== ROLE_CODE_APPLICATION_SUR_DEMANDE) return false;
  const reglage = await lireReglageSecurite();
  if (!reglage.codeApplicationStructures) return false;
  if (ouverteLe && reglage.depuis && ouverteLe < new Date(reglage.depuis)) return false;
  return true;
}

export async function etatSecuriteConnexion(): Promise<SecuriteConnexionView> {
  const reglage = await lireReglageSecurite();
  const actifs = { role: ROLE_CODE_APPLICATION_SUR_DEMANDE, estActif: true, supprimeLe: null } as const;
  const [total, configures] = await Promise.all([
    prisma.utilisateur.count({ where: actifs }),
    prisma.utilisateur.count({ where: { ...actifs, twoFaActive: true } }),
  ]);
  return { ...reglage, structures: { total, configures } };
}

/** Le super admin seul, et seulement avec son mot de passe et son code. */
export async function modifierSecuriteConnexion(
  userId: string,
  dto: ModifierSecuriteConnexionDto,
): Promise<SecuriteConnexionView> {
  const auteur = await prisma.utilisateur.findUnique({
    where: { id: userId },
    select: {
      id: true, role: true, email: true, prenom: true, nom: true, langue: true,
      motDePasseHash: true, twoFaActive: true, twoFaSecret: true,
    },
  });
  if (!auteur) throw new NotFoundError('Compte introuvable');
  if (auteur.role !== 'SUPER_ADMIN') throw new ForbiddenError('Réservé au super admin.');
  if (!(await verifyPassword(dto.motDePasse, auteur.motDePasseHash))) {
    throw new ValidationError('Mot de passe incorrect.');
  }
  if (!(await verifierSecondFacteur(auteur, dto.code))) {
    throw new ValidationError('Code incorrect. Tapez les 6 chiffres affichés maintenant dans l’application.');
  }

  const actuel = await lireReglageSecurite();
  // Reactiver ne repousse pas la date : seules comptent les sessions ouvertes
  // avant la premiere activation encore en cours.
  const reglage: Reglage = dto.codeApplicationStructures
    ? { codeApplicationStructures: true, depuis: actuel.codeApplicationStructures && actuel.depuis ? actuel.depuis : new Date().toISOString() }
    : { codeApplicationStructures: false, depuis: null };
  const valeurs = reglage as unknown as Prisma.InputJsonValue;
  await prisma.parametresSysteme.upsert({
    where: { id: ID_SECURITE_CONNEXION },
    create: { id: ID_SECURITE_CONNEXION, valeurs, idModifiePar: userId },
    update: { valeurs, idModifiePar: userId },
  });
  await cacheDel(CACHE_KEY);
  return etatSecuriteConnexion();
}
