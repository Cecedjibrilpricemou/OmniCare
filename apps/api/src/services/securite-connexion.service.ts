// Securite (2026-12-28) : le code d'application des admins de structure, puis
// de leur personnel.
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
//
// Ensuite seulement, chaque admin de structure peut l'exiger de son personnel
// (hopital, clinique, laboratoire ; pas les pharmacies pour l'instant). Tant
// que le super admin ne l'a pas active, aucune structure n'a ce reglage ; s'il
// le desactive, les reglages des structures sont retires.
//
// Chaque changement se confirme par le mot de passe et le code de qui le
// fait, et chacun des comptes concernes est prevenu (courriel et
// notification ; jamais de SMS).
import {
  estPersonnelCodeApplication, exigeCodeApplication, ROLE_CODE_APPLICATION_SUR_DEMANDE, ROLES_PERSONNEL_CODE_APPLICATION,
  type ModifierSecuriteConnexionDto, type ModifierSecuriteConnexionStructureDto,
  type SecuriteConnexionStructureView, type SecuriteConnexionView,
} from '@baobaoheath/shared-types';
import { TypeStructure, type Prisma, type Role } from '../config/generated/client/client';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { cacheDel, withCache } from '../utils/cache';
import { ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { verifyPassword } from '../utils/password.utils';
import { verifierSecondFacteur } from './code-application.service';
import { envoyerAnnonceCodeApplication } from './email.service';
import { langueDe } from './message-sortant.service';
import { notifierSansBloquer } from './notification.service';

/** Une ligne a part des parametres generaux : le PUT /parametres ne la touche pas. */
export const ID_SECURITE_CONNEXION = 'securite-connexion';
/** Une ligne par structure : deux directeurs qui reglent en meme temps ne s'ecrasent pas. */
export const PREFIXE_SECURITE_STRUCTURE = `${ID_SECURITE_CONNEXION}:`;
const CACHE_KEY = 'parametres:securite-connexion';
const cleCacheStructure = (idStructure: string) => `${CACHE_KEY}:${idStructure}`;
const CACHE_TTL_SECONDES = 60;

interface Reglage {
  codeApplicationStructures: boolean;
  /** ISO : le moment de l'activation. */
  depuis: string | null;
}

interface ReglageStructure {
  actif: boolean;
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

function lireValeursStructure(valeurs: unknown): ReglageStructure {
  if (typeof valeurs !== 'object' || valeurs === null) return { actif: false, depuis: null };
  const v = valeurs as Record<string, unknown>;
  return { actif: v['actif'] === true, depuis: typeof v['depuis'] === 'string' ? v['depuis'] : null };
}

export async function lireReglageSecurite(): Promise<Reglage> {
  return withCache(CACHE_KEY, CACHE_TTL_SECONDES, async () => {
    const ligne = await prisma.parametresSysteme.findUnique({ where: { id: ID_SECURITE_CONNEXION } });
    return lireValeurs(ligne?.valeurs);
  });
}

async function lireReglageStructure(idStructure: string): Promise<ReglageStructure> {
  return withCache(cleCacheStructure(idStructure), CACHE_TTL_SECONDES, async () => {
    const ligne = await prisma.parametresSysteme.findUnique({ where: { id: PREFIXE_SECURITE_STRUCTURE + idStructure } });
    return lireValeursStructure(ligne?.valeurs);
  });
}

const avant = (ouverteLe: Date | undefined, depuis: string | null) =>
  !!ouverteLe && !!depuis && ouverteLe < new Date(depuis);

/**
 * Le compte doit-il passer par le code d'application ? `ouverteLe` : la
 * session en cours ; ouverte avant l'activation, elle n'est pas arretee.
 * Sans `ouverteLe` (une connexion qui commence), la regle s'applique.
 * `idStructure` : la structure du compte, pour son personnel.
 */
export async function codeApplicationExige(role: string, ouverteLe?: Date, idStructure?: string | null): Promise<boolean> {
  if (exigeCodeApplication(role)) return true;
  const admin = role === ROLE_CODE_APPLICATION_SUR_DEMANDE;
  const personnel = estPersonnelCodeApplication(role) && !!idStructure;
  if (!admin && !personnel) return false;
  const reglage = await lireReglageSecurite();
  if (!reglage.codeApplicationStructures) return false;
  if (avant(ouverteLe, reglage.depuis)) return false;
  if (admin) return true;
  const structure = await lireReglageStructure(idStructure!);
  return structure.actif && !avant(ouverteLe, structure.depuis);
}

// ── Les annonces : un courriel clair et une notification a chacun ──

interface Destinataire {
  id: string; email: string | null; prenom: string; nom: string; langue: string;
}

const CHAMPS_DESTINATAIRE = { id: true, email: true, prenom: true, nom: true, langue: true } as const;

/**
 * En arriere-plan : la reponse n'attend pas des centaines de courriels. Un
 * courriel qui echoue n'arrete pas les suivants ; la notification reste.
 */
function annoncer(destinataires: Destinataire[], evenement: 'EXIGE' | 'LEVE', structure: string | null): Promise<void> {
  return (async () => {
    for (const d of destinataires) {
      const en = langueDe(d) === 'en';
      await notifierSansBloquer({
        idUtilisateur: d.id,
        type: 'SECURITE_COMPTE',
        titre: evenement === 'EXIGE'
          ? (en ? 'Authenticator app required' : 'Application d’authentification obligatoire')
          : (en ? 'Back to the email code' : 'Retour au code par e-mail'),
        contenu: evenement === 'EXIGE'
          ? (en
            ? 'At your next sign-in, you will set up an authenticator app (Google or Microsoft Authenticator). The details are in your email.'
            : 'À votre prochaine connexion, vous mettrez en place une application d’authentification (Google ou Microsoft Authenticator). Le détail est dans votre e-mail.')
          : (en
            ? 'At your next sign-in, you will again receive a code by email.'
            : 'À votre prochaine connexion, vous recevrez de nouveau un code par e-mail.'),
      });
      if (!d.email) continue;
      try {
        await envoyerAnnonceCodeApplication({
          destinataire: d.email, prenomNom: `${d.prenom} ${d.nom}`, evenement, structure, langue: langueDe(d),
        });
      } catch (error) {
        logger.error('[CODE APPLICATION] annonce non envoyee', {
          idUtilisateur: d.id, evenement, error: error instanceof Error ? error.message : error,
        });
      }
    }
  })();
}

const COMPTE_ACTIF = { estActif: true, supprimeLe: null } as const;
const ADMINS_STRUCTURE = { role: ROLE_CODE_APPLICATION_SUR_DEMANDE as Role, ...COMPTE_ACTIF };
const personnelDe = (idStructure: string) =>
  ({ idStructure, role: { in: [...ROLES_PERSONNEL_CODE_APPLICATION] as Role[] }, ...COMPTE_ACTIF });

/** Pour les tests : la derniere annonce partie en arriere-plan. */
let derniereAnnonce: Promise<void> = Promise.resolve();
export const annonceEnCours = () => derniereAnnonce;

// ── Le super admin ──

export async function etatSecuriteConnexion(): Promise<SecuriteConnexionView> {
  const reglage = await lireReglageSecurite();
  const [total, configures] = await Promise.all([
    prisma.utilisateur.count({ where: ADMINS_STRUCTURE }),
    prisma.utilisateur.count({ where: { ...ADMINS_STRUCTURE, twoFaActive: true } }),
  ]);
  return { ...reglage, structures: { total, configures } };
}

type Auteur = {
  id: string; role: Role; email: string | null; prenom: string; nom: string; langue: string;
  motDePasseHash: string; twoFaActive: boolean; twoFaSecret: string | null; idStructure: string | null;
};

async function lireAuteur(userId: string): Promise<Auteur> {
  const auteur = await prisma.utilisateur.findUnique({
    where: { id: userId },
    select: {
      id: true, role: true, email: true, prenom: true, nom: true, langue: true,
      motDePasseHash: true, twoFaActive: true, twoFaSecret: true, idStructure: true,
    },
  });
  if (!auteur) throw new NotFoundError('Compte introuvable');
  return auteur as Auteur;
}

async function verifierConfirmation(auteur: Auteur, motDePasse: string, code: string): Promise<void> {
  if (!(await verifyPassword(motDePasse, auteur.motDePasseHash))) {
    throw new ValidationError('Mot de passe incorrect.');
  }
  if (!(await verifierSecondFacteur(auteur, code))) {
    throw new ValidationError('Code incorrect. Tapez les 6 chiffres affichés maintenant dans l’application.');
  }
}

/** Le super admin seul, et seulement avec son mot de passe et son code. */
export async function modifierSecuriteConnexion(
  userId: string,
  dto: ModifierSecuriteConnexionDto,
): Promise<SecuriteConnexionView> {
  const auteur = await lireAuteur(userId);
  if (auteur.role !== 'SUPER_ADMIN') throw new ForbiddenError('Réservé au super admin.');
  await verifierConfirmation(auteur, dto.motDePasse, dto.code);

  const actuel = await lireReglageSecurite();
  const change = actuel.codeApplicationStructures !== dto.codeApplicationStructures;
  // Reactiver ne repousse pas la date : seules comptent les sessions ouvertes
  // avant la premiere activation encore en cours.
  const reglage: Reglage = dto.codeApplicationStructures
    ? { codeApplicationStructures: true, depuis: actuel.codeApplicationStructures && actuel.depuis ? actuel.depuis : new Date().toISOString() }
    : { codeApplicationStructures: false, depuis: null };
  const valeurs = reglage as unknown as Prisma.InputJsonValue;

  // Desactiver retire aussi les reglages des structures : reactiver plus tard
  // repart de zero, sans exiger en silence ce que personne n'a redemande.
  const structuresActives = !dto.codeApplicationStructures && change
    ? await prisma.parametresSysteme.findMany({ where: { id: { startsWith: PREFIXE_SECURITE_STRUCTURE } }, select: { id: true, valeurs: true } })
    : [];
  await prisma.$transaction([
    prisma.parametresSysteme.upsert({
      where: { id: ID_SECURITE_CONNEXION },
      create: { id: ID_SECURITE_CONNEXION, valeurs, idModifiePar: userId },
      update: { valeurs, idModifiePar: userId },
    }),
    ...(structuresActives.length
      ? [prisma.parametresSysteme.deleteMany({ where: { id: { in: structuresActives.map((s) => s.id) } } })]
      : []),
  ]);
  await cacheDel(CACHE_KEY);
  for (const s of structuresActives) await cacheDel(cleCacheStructure(s.id.slice(PREFIXE_SECURITE_STRUCTURE.length)));

  if (change) {
    const admins = await prisma.utilisateur.findMany({ where: ADMINS_STRUCTURE, select: CHAMPS_DESTINATAIRE });
    const idsStructures = structuresActives
      .filter((s) => lireValeursStructure(s.valeurs).actif)
      .map((s) => s.id.slice(PREFIXE_SECURITE_STRUCTURE.length));
    const personnel = idsStructures.length
      ? await prisma.utilisateur.findMany({
        where: { idStructure: { in: idsStructures }, role: { in: [...ROLES_PERSONNEL_CODE_APPLICATION] as Role[] }, ...COMPTE_ACTIF },
        select: CHAMPS_DESTINATAIRE,
      })
      : [];
    derniereAnnonce = annoncer([...admins, ...personnel], dto.codeApplicationStructures ? 'EXIGE' : 'LEVE', null);
  }
  return etatSecuriteConnexion();
}

// ── L'administrateur de structure, pour son personnel ──

async function structureDeLAdmin(auteur: Auteur): Promise<{ id: string; nom: string }> {
  if (auteur.role !== ROLE_CODE_APPLICATION_SUR_DEMANDE || !auteur.idStructure) {
    throw new ForbiddenError('Réservé à l’administrateur de la structure.');
  }
  const structure = await prisma.structureSante.findUnique({
    where: { id: auteur.idStructure }, select: { id: true, nom: true, type: true },
  });
  if (!structure) throw new ForbiddenError('Aucune structure assignée');
  if (structure.type === TypeStructure.PHARMACIE) {
    throw new ForbiddenError('Pas encore disponible pour les pharmacies.');
  }
  return structure;
}

export async function etatSecuriteStructure(userId: string): Promise<SecuriteConnexionStructureView> {
  const auteur = await lireAuteur(userId);
  const structure = await structureDeLAdmin(auteur);
  const global = await lireReglageSecurite();
  const reglage = global.codeApplicationStructures ? await lireReglageStructure(structure.id) : { actif: false, depuis: null };
  const [total, configures] = await Promise.all([
    prisma.utilisateur.count({ where: personnelDe(structure.id) }),
    prisma.utilisateur.count({ where: { ...personnelDe(structure.id), twoFaActive: true } }),
  ]);
  return {
    disponible: global.codeApplicationStructures,
    actif: reglage.actif,
    depuis: reglage.depuis,
    adminAConfigure: auteur.twoFaActive,
    personnel: { total, configures },
  };
}

/** Pour l'ecran : la carte n'existe que si le super admin l'a active. */
export async function securitePersonnelDisponible(role: string): Promise<boolean> {
  if (role !== ROLE_CODE_APPLICATION_SUR_DEMANDE) return false;
  return (await lireReglageSecurite()).codeApplicationStructures;
}

export async function modifierSecuriteStructure(
  userId: string,
  dto: ModifierSecuriteConnexionStructureDto,
): Promise<SecuriteConnexionStructureView> {
  const auteur = await lireAuteur(userId);
  const structure = await structureDeLAdmin(auteur);
  if (!(await lireReglageSecurite()).codeApplicationStructures) {
    throw new ForbiddenError('Pas encore disponible : la plateforme ne l’a pas activé.');
  }
  if (!auteur.twoFaActive) {
    throw new ValidationError('Mettez d’abord en place l’application d’authentification sur votre propre compte.');
  }
  await verifierConfirmation(auteur, dto.motDePasse, dto.code);

  const actuel = await lireReglageStructure(structure.id);
  const id = PREFIXE_SECURITE_STRUCTURE + structure.id;
  if (dto.actif) {
    const valeurs = { actif: true, depuis: actuel.actif && actuel.depuis ? actuel.depuis : new Date().toISOString() } as unknown as Prisma.InputJsonValue;
    await prisma.parametresSysteme.upsert({
      where: { id },
      create: { id, valeurs, idModifiePar: userId },
      update: { valeurs, idModifiePar: userId },
    });
  } else {
    await prisma.parametresSysteme.deleteMany({ where: { id } });
  }
  await cacheDel(cleCacheStructure(structure.id));

  if (actuel.actif !== dto.actif) {
    const personnel = await prisma.utilisateur.findMany({ where: personnelDe(structure.id), select: CHAMPS_DESTINATAIRE });
    derniereAnnonce = annoncer(personnel, dto.actif ? 'EXIGE' : 'LEVE', structure.nom);
  }
  return etatSecuriteStructure(userId);
}
