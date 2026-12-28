// Securite S1d (2026-12-06) : le code d'application des comptes du back-office.
//
// Super admin, admin national et admin regional se connectent avec leur mot
// de passe puis le code a 6 chiffres de leur application (Google
// Authenticator, Microsoft Authenticator). Ce code remplace pour eux le code
// par courriel : une boite de courriel piratee ne suffit plus, il faut le
// telephone.
//
// Le parcours :
//   - preparer : une cle neuve, chiffree en base, rendue une fois pour le QR ;
//   - activer : le premier code prouve que l'application la lit bien ; dix
//     codes de secours sont rendus, une seule fois ;
//   - a chaque connexion : le code de l'application, ou un code de secours ;
//   - telephone perdu : un super admin reinitialise, le titulaire refait la
//     mise en place a sa connexion suivante.
import { createHmac, randomInt } from 'crypto';
import {
  peutAvoirCodeApplication,
  type CodesSecoursView, type EtatCodeApplicationView, type PreparationCodeApplicationView,
} from '@baobaoheath/shared-types';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { prisma } from '../config/prisma';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/app-error';
import { decryptField, encryptField } from '../utils/encryption.utils';
import { cleLisible, genererCleTotp, lienOtpauth, verifierCodeTotp } from '../utils/totp';
import { envoyerAlerteCodeApplication } from './email.service';
import { langueDe } from './message-sortant.service';
import { notifierSansBloquer } from './notification.service';
import { getIdentitePlateforme } from './parametres.service';

export const NOMBRE_CODES_SECOURS = 10;
/** Ni 0/O, ni 1/I/L : un code recopie d'un papier ne doit pas preter a confusion. */
const ALPHABET_SECOURS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const FORME_CODE_SECOURS = /^[A-Z0-9]{8}$/;

/** « K7QM-3XPA » : 8 caracteres, environ 40 bits. */
export function genererCodeSecours(): string {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += ALPHABET_SECOURS[randomInt(0, ALPHABET_SECOURS.length)];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Majuscules, sans espace ni tiret : « k7qm 3xpa » vaut « K7QM-3XPA ». */
export function normaliserCodeSecours(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, '');
}

/**
 * L'empreinte gardee en base. Une cle du serveur la protege : la base seule,
 * volee, ne permet pas de retrouver les codes en les essayant tous.
 */
export function empreinteCodeSecours(code: string): string {
  return createHmac('sha256', env.JWT_SECRET).update('code-secours-v1:').update(normaliserCodeSecours(code)).digest('hex');
}

async function compteConcerne(idUtilisateur: string) {
  const utilisateur = await prisma.utilisateur.findUnique({
    where: { id: idUtilisateur },
    select: {
      id: true, role: true, email: true, telephone: true, prenom: true, nom: true, langue: true,
      twoFaActive: true, twoFaSecret: true, twoFaActiveLe: true,
    },
  });
  if (!utilisateur) throw new NotFoundError('Compte introuvable');
  // 2026-12-28 : l'admin de structure aussi, quand le super admin l'exige.
  if (!peutAvoirCodeApplication(utilisateur.role)) {
    throw new ForbiddenError('Le code d’application est réservé aux comptes du back-office.');
  }
  return utilisateur;
}

export async function etatCodeApplication(idUtilisateur: string): Promise<EtatCodeApplicationView> {
  const utilisateur = await compteConcerne(idUtilisateur);
  const codesSecoursRestants = utilisateur.twoFaActive
    ? await prisma.codeSecours.count({ where: { idUtilisateur, utiliseLe: null } })
    : 0;
  return {
    actif: utilisateur.twoFaActive,
    activeLe: utilisateur.twoFaActiveLe?.toISOString() ?? null,
    codesSecoursRestants,
  };
}

/**
 * Une cle neuve pour l'application. Refusee si le code est deja actif : le
 * changer passe par une reinitialisation, qu'un super admin decide.
 */
export async function preparerCodeApplication(idUtilisateur: string): Promise<PreparationCodeApplicationView> {
  const utilisateur = await compteConcerne(idUtilisateur);
  if (utilisateur.twoFaActive) throw new ConflictError('Le code d’application est déjà en place sur ce compte.');

  const cle = genererCleTotp();
  await prisma.utilisateur.update({ where: { id: idUtilisateur }, data: { twoFaSecret: encryptField(cle) } });

  const { nom } = await getIdentitePlateforme();
  return {
    lienOtpauth: lienOtpauth(cle, nom, utilisateur.email ?? utilisateur.telephone),
    cle: cleLisible(cle),
  };
}

function nouveauxCodesSecours(): { codes: string[]; empreintes: string[] } {
  const codes = new Set<string>();
  while (codes.size < NOMBRE_CODES_SECOURS) codes.add(genererCodeSecours());
  const liste = [...codes];
  return { codes: liste, empreintes: liste.map(empreinteCodeSecours) };
}

/** Le premier code de l'application : il met le code en service et rend les codes de secours. */
export async function activerCodeApplication(idUtilisateur: string, code: string): Promise<CodesSecoursView> {
  const utilisateur = await compteConcerne(idUtilisateur);
  if (utilisateur.twoFaActive) throw new ConflictError('Le code d’application est déjà en place sur ce compte.');
  if (!utilisateur.twoFaSecret) throw new ValidationError('Scannez d’abord le QR code avec votre application.');

  const pas = verifierCodeTotp(decryptField(utilisateur.twoFaSecret), code);
  if (pas === null) {
    throw new ValidationError('Code incorrect. Tapez les 6 chiffres affichés maintenant dans l’application, et vérifiez que l’heure du téléphone est automatique.');
  }

  const { codes, empreintes } = nouveauxCodesSecours();
  await prisma.$transaction(async (tx) => {
    // Le filtre sur twoFaActive : deux activations simultanees n'en font qu'une.
    const active = await tx.utilisateur.updateMany({
      where: { id: idUtilisateur, twoFaActive: false },
      data: { twoFaActive: true, twoFaActiveLe: new Date(), twoFaDernierPas: pas },
    });
    if (active.count === 0) throw new ConflictError('Le code d’application est déjà en place sur ce compte.');
    await tx.codeSecours.deleteMany({ where: { idUtilisateur } });
    await tx.codeSecours.createMany({ data: empreintes.map((codeHash) => ({ idUtilisateur, codeHash })) });
  });

  const en = langueDe(utilisateur) === 'en';
  void notifierSansBloquer({
    idUtilisateur,
    type: 'SECURITE_COMPTE',
    titre: en ? 'Authenticator app code turned on' : 'Code d’application activé',
    contenu: en
      ? 'From now on, your account asks for the code of your authenticator app at each sign-in.'
      : 'Désormais, votre compte demande le code de votre application à chaque connexion.',
  });
  return { codes };
}

/**
 * Le code de l'application, une seule fois : un code accepte ne resert pas,
 * meme dans sa demi-minute. Le filtre sur le dernier pas le garantit aussi
 * entre deux demandes simultanees.
 */
async function consommerCodeApplication(
  utilisateur: { id: string; twoFaSecret: string | null },
  code: string,
): Promise<boolean> {
  if (!utilisateur.twoFaSecret) return false;
  const pas = verifierCodeTotp(decryptField(utilisateur.twoFaSecret), code);
  if (pas === null) return false;
  const pris = await prisma.utilisateur.updateMany({
    where: { id: utilisateur.id, OR: [{ twoFaDernierPas: null }, { twoFaDernierPas: { lt: pas } }] },
    data: { twoFaDernierPas: pas },
  });
  return pris.count > 0;
}

/** Un code de secours, une seule fois. Le titulaire est prevenu de chaque usage. */
async function consommerCodeSecours(
  utilisateur: { id: string; email: string | null; prenom: string; nom: string; langue: string },
  code: string,
): Promise<boolean> {
  const normalise = normaliserCodeSecours(code);
  if (!FORME_CODE_SECOURS.test(normalise)) return false;
  const trouve = await prisma.codeSecours.findFirst({
    where: { idUtilisateur: utilisateur.id, codeHash: empreinteCodeSecours(normalise), utiliseLe: null },
    select: { id: true },
  });
  if (!trouve) return false;
  const pris = await prisma.codeSecours.updateMany({ where: { id: trouve.id, utiliseLe: null }, data: { utiliseLe: new Date() } });
  if (pris.count === 0) return false;

  const restants = await prisma.codeSecours.count({ where: { idUtilisateur: utilisateur.id, utiliseLe: null } });
  alerter(utilisateur, 'SECOURS_UTILISE', restants);
  return true;
}

/**
 * La seconde etape de la connexion d'un compte du back-office : le code de
 * l'application (6 chiffres) ou un code de secours.
 */
export async function verifierSecondFacteur(
  utilisateur: { id: string; email: string | null; prenom: string; nom: string; langue: string; twoFaActive: boolean; twoFaSecret: string | null },
  code: string,
): Promise<boolean> {
  if (!utilisateur.twoFaActive) return false;
  const saisi = code.trim();
  if (/^\d{6}$/.test(saisi)) return consommerCodeApplication(utilisateur, saisi);
  return consommerCodeSecours(utilisateur, saisi);
}

/** De nouveaux codes de secours ; les anciens ne valent plus. Demande le code de l'application. */
export async function regenererCodesSecours(idUtilisateur: string, code: string): Promise<CodesSecoursView> {
  const utilisateur = await compteConcerne(idUtilisateur);
  if (!utilisateur.twoFaActive) throw new ValidationError('Mettez d’abord en place le code d’application.');
  if (!(await consommerCodeApplication(utilisateur, code))) {
    throw new ValidationError('Code incorrect. Tapez les 6 chiffres affichés maintenant dans l’application.');
  }
  const { codes, empreintes } = nouveauxCodesSecours();
  await prisma.$transaction([
    prisma.codeSecours.deleteMany({ where: { idUtilisateur } }),
    prisma.codeSecours.createMany({ data: empreintes.map((codeHash) => ({ idUtilisateur, codeHash })) }),
  ]);
  return { codes };
}

/**
 * Telephone perdu : le code est retire, les codes de secours aussi, et toutes
 * les sessions du compte sont fermees. A sa connexion suivante, le titulaire
 * recoit un code par courriel puis refait la mise en place.
 *
 * `auteur` est le super admin qui le decide ; null pour la commande serveur,
 * le dernier recours quand le seul super admin a tout perdu.
 */
export async function reinitialiserCodeApplication(
  idCible: string,
  auteur: { userId: string } | null,
  motif: string,
): Promise<void> {
  const cible = await compteConcerne(idCible);
  await prisma.$transaction(async (tx) => {
    await tx.utilisateur.update({
      where: { id: idCible },
      data: { twoFaActive: false, twoFaSecret: null, twoFaActiveLe: null, twoFaDernierPas: null },
    });
    await tx.codeSecours.deleteMany({ where: { idUtilisateur: idCible } });
    await tx.session.deleteMany({ where: { idUtilisateur: idCible } });
    // La route est deja journalisee (toute methode POST l'est). La commande
    // serveur, elle, n'a pas de requete : elle laisse sa propre ligne.
    if (!auteur) {
      await tx.journalAudit.create({
        data: {
          idUtilisateur: idCible,
          action: 'COMMANDE reinitialiser-code-application',
          ressource: 'utilisateurs',
          idRessource: idCible,
          metadonnees: { motif, origine: 'commande serveur' },
        },
      });
    }
  });
  logger.warn('[CODE APPLICATION] reinitialise', { idCible, auteur: auteur?.userId ?? 'commande serveur' });
  alerter(cible, 'REINITIALISE', 0);
}

function alerter(
  utilisateur: { id: string; email: string | null; prenom: string; nom: string; langue: string },
  evenement: 'SECOURS_UTILISE' | 'REINITIALISE',
  restants: number,
): void {
  const en = langueDe(utilisateur) === 'en';
  const secours = evenement === 'SECOURS_UTILISE';
  void notifierSansBloquer({
    idUtilisateur: utilisateur.id,
    type: 'SECURITE_COMPTE',
    titre: secours
      ? (en ? 'A backup code was used' : 'Un code de secours a été utilisé')
      : (en ? 'Your authenticator app code was reset' : 'Votre code d’application a été réinitialisé'),
    contenu: secours
      ? (en
        ? `A backup code was used to sign in to your account. ${restants} left.`
        : `Un code de secours a servi à ouvrir votre compte. Il en reste ${restants}.`)
      : (en
        ? 'At your next sign-in, you will set up your authenticator app again.'
        : 'À votre prochaine connexion, vous referez la mise en place de votre application.'),
  });
  if (!utilisateur.email) return;
  const destinataire = utilisateur.email;
  void Promise.resolve()
    .then(() => envoyerAlerteCodeApplication({
      destinataire,
      prenomNom: `${utilisateur.prenom} ${utilisateur.nom}`,
      evenement,
      restants,
      langue: langueDe(utilisateur),
    }))
    .catch((error: unknown) => logger.error('[CODE APPLICATION] alerte non envoyee', {
      idUtilisateur: utilisateur.id,
      error: error instanceof Error ? error.message : error,
    }));
}
