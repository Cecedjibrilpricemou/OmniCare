import { randomBytes, randomInt, randomUUID, createHash, createHmac } from 'crypto';
import { estPersonnelCodeApplication, ROLE_CODE_APPLICATION_SUR_DEMANDE, type EspacePlateforme } from '@baobaoheath/shared-types';
import { HorsEspaceError, roleDansLEspace, verifierEspace } from '../utils/espace';
import { Role, TypeEvenementConnexion } from '../config/generated/client/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { ForgotPasswordDto, LoginDto, LoginResult, RegisterDto, ResetPasswordDto, TokenPair, VerifyLoginOtpDto } from '../types/auth.types';
import { generateTokenPair, verifyRefreshToken } from '../utils/jwt.utils';
import { hashPassword, verifyPassword } from '../utils/password.utils';
import { peutRenvoyerOtpEnClair } from '../utils/otp-developpement';
import { assertMotDePasseConforme } from '../utils/politique-mot-de-passe';
import { envoyerAlerteBlocageCompte, envoyerEmailResetMotDePasse, envoyerOtpConnexion } from './email.service';
import { notifierSansBloquer } from './notification.service';
import { reconnaitreAppareil } from './appareils.service';
import { verifierSecondFacteur } from './code-application.service';
import { codeApplicationExige, securitePersonnelDisponible } from './securite-connexion.service';
import { initialiserConsentementsParDefaut } from './privacy.service';
import { assertNomModifiableParLePatient } from './patient.service';
import { lireDateNaissance } from './identite.service';
import { assertNomModifiableParLeProfessionnel } from './compte.service';
import {
  AppError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../utils/app-error';
import { logger } from '../config/logger';
import { masquerAdresse } from '../utils/erreur-journal';
import { espaceDeLUtilisateur } from './apparence.service';
import { langueDe } from './message-sortant.service';

const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OTP_TTL_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;

/**
 * S1a (2026-12-06) : un compte inconnu ou desactive repond dans le meme temps
 * qu'un mot de passe faux. Sans cela, la duree de la reponse disait si un
 * numero ou une adresse avait un compte. Le hachage est calcule une fois.
 */
let hachageFictif: Promise<string> | null = null;
function verifierContreUnHachageFictif(motDePasse: string): Promise<boolean> {
  hachageFictif ??= (async () => hashPassword(randomBytes(24).toString('hex')))();
  return hachageFictif.then((h) => verifyPassword(motDePasse, h));
}

/**
 * S1a : un seul message a l'etape du code, quel que soit l'echec (adresse
 * inconnue, compte desactive, compte patient, pas de code en cours). Avant,
 * « Compte introuvable » disait a n'importe qui si une adresse avait un compte.
 */
function codeConnexionInvalide(): ValidationError {
  return new ValidationError('Code incorrect ou expire. Veuillez relancer la connexion');
}

// ── Securite S1b (2026-12-06) : blocage progressif par compte ───────
// La limite par adresse internet (20 essais en 15 min) ne suffit pas : un
// pirate qui change d'adresse essayait sans fin sur le meme compte. Apres
// 5 echecs, le compte refuse tout mot de passe, meme le bon, pendant
// 15 min ; puis 1 h, puis 24 h si les essais reprennent. Le blocage reste
// court pour qu'un pirate ne puisse pas fermer longtemps le compte d'un
// autre, et « mot de passe oublie » le leve. Le message de blocage dit que
// le compte existe, mais seulement a qui vient d'echouer 5 fois dessus.
export const SEUIL_ECHECS_CONNEXION = 5;
export const DUREES_BLOCAGE_MINUTES = [15, 60, 24 * 60] as const;

/** Les compteurs a zero : apres une connexion reussie ou un nouveau mot de passe. */
export const COMPTEURS_BLOCAGE_A_ZERO = { echecsConnexion: 0, niveauBlocage: 0, bloqueJusquA: null } as const;

function dureeLisible(minutes: number, langue: 'fr' | 'en'): string {
  if (minutes < 60) return langue === 'en' ? `${minutes} minutes` : `${minutes} minutes`;
  const heures = Math.round(minutes / 60);
  if (langue === 'en') return heures === 1 ? '1 hour' : `${heures} hours`;
  return heures === 1 ? '1 heure' : `${heures} heures`;
}

export function compteBloque(jusqua: Date, maintenant = new Date()): AppError {
  const minutes = Math.max(1, Math.ceil((jusqua.getTime() - maintenant.getTime()) / 60_000));
  return new AppError(
    `Trop d'essais ratés : ce compte est bloqué pendant encore ${dureeLisible(minutes, 'fr')}. Vous pouvez aussi utiliser « Mot de passe oublié ».`,
    429,
    true,
    { code: 'COMPTE_BLOQUE', minutes },
  );
}

/**
 * Un mot de passe faux de plus. Au seuil, le compte est bloque, le compteur
 * repart de zero et le titulaire est prevenu. Renvoie la fin du blocage
 * s'il vient d'etre pose.
 */
async function noterEchecConnexion(utilisateur: {
  id: string; email: string | null; prenom: string; nom: string; langue?: string | null;
}): Promise<Date | null> {
  const maj = await prisma.utilisateur.update({
    where: { id: utilisateur.id },
    data: { echecsConnexion: { increment: 1 } },
    select: { echecsConnexion: true, niveauBlocage: true },
  });
  if (maj.echecsConnexion < SEUIL_ECHECS_CONNEXION) return null;

  const minutes = DUREES_BLOCAGE_MINUTES[Math.min(maj.niveauBlocage, DUREES_BLOCAGE_MINUTES.length - 1)];
  const jusqua = new Date(Date.now() + minutes * 60_000);
  // Une seule ecriture conditionnelle : deux echecs simultanes au seuil ne
  // posent qu'un blocage et ne previennent qu'une fois.
  const pose = await prisma.utilisateur.updateMany({
    where: { id: utilisateur.id, echecsConnexion: { gte: SEUIL_ECHECS_CONNEXION } },
    data: { echecsConnexion: 0, niveauBlocage: { increment: 1 }, bloqueJusquA: jusqua },
  });
  if (pose.count === 0) return null;

  const langue = langueDe(utilisateur);
  // Dans la plateforme pour tous (le patient sans adresse la verra a sa
  // prochaine connexion), et par courriel quand il y en a un.
  void notifierSansBloquer({
    idUtilisateur: utilisateur.id,
    type: 'SECURITE_COMPTE',
    titre: langue === 'en' ? 'Account temporarily locked' : 'Compte bloqué pour un moment',
    contenu: langue === 'en'
      ? `Several wrong passwords were entered on your account: it was locked for ${dureeLisible(minutes, 'en')}. If it was not you, change your password.`
      : `Plusieurs mots de passe faux ont été saisis sur votre compte : il a été bloqué pendant ${dureeLisible(minutes, 'fr')}. Si ce n'était pas vous, changez votre mot de passe.`,
  });
  if (utilisateur.email) {
    const destinataire = utilisateur.email;
    void Promise.resolve()
      .then(() => envoyerAlerteBlocageCompte({
        destinataire,
        prenomNom: `${utilisateur.prenom} ${utilisateur.nom}`,
        duree: dureeLisible(minutes, langue),
        langue,
      }))
      .catch((error: unknown) => logger.error('[AUTH] Alerte de blocage non envoyee', {
        idUtilisateur: utilisateur.id,
        error: error instanceof Error ? error.message : error,
      }));
  }
  return jusqua;
}

export interface ContexteConnexion {
  ipAdresse?: string | null;
  userAgent?: string | null;
  /** V2 : l'espace d'ou vient la demande ; absent en V1. */
  espace?: EspacePlateforme | null;
  /** S1c : le jeton du cookie `bb_appareil`, pour reconnaitre l'appareil. */
  jetonAppareil?: string | null;
}

type UtilisateurConnexion = { id: string; idStructure?: string | null };

async function enregistrerEvenementConnexion(
  type: TypeEvenementConnexion,
  contexte: ContexteConnexion,
  utilisateur?: UtilisateurConnexion,
  identifiant?: string,
): Promise<void> {
  await prisma.evenementConnexion.create({
    data: {
      type,
      ipAdresse: contexte.ipAdresse?.slice(0, 100) ?? null,
      userAgent: contexte.userAgent?.slice(0, 1000) ?? null,
      identifiantHash: !utilisateur && identifiant
        ? createHmac('sha256', env.JWT_SECRET)
          .update('connection-identifier-v1:')
          .update(identifiant.trim().toLowerCase())
          .digest('hex')
        : null,
      idUtilisateur: utilisateur?.id ?? null,
      idStructure: utilisateur?.idStructure ?? null,
    },
  });
}

function canUseDevOtpFallback(): boolean {
  return peutRenvoyerOtpEnClair();
}

/** Exportee pour la connexion Google (connexion-google.service). */
export async function createSessionTokens(
  utilisateur: { id: string; role: Role; idStructure?: string | null },
  contexte: ContexteConnexion = {},
): Promise<TokenPair> {
  const sessionId = randomUUID();
  const tokenPair = generateTokenPair({ userId: utilisateur.id, role: utilisateur.role, sessionId });

  await prisma.$transaction(async (tx) => {
    await tx.session.create({
      data: {
        id: sessionId,
        refreshToken: tokenPair.refreshToken,
        expireLe: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        idUtilisateur: utilisateur.id,
        ipAdresse: contexte.ipAdresse ?? null,
        userAgent: contexte.userAgent?.slice(0, 1000) ?? null,
      },
    });

    await tx.utilisateur.update({
      where: { id: utilisateur.id },
      data: { derniereConnexion: new Date() },
    });

    if (utilisateur.idStructure) {
      await tx.evenementConnexion.create({
        data: {
          type: TypeEvenementConnexion.CONNEXION_REUSSIE,
          ipAdresse: contexte.ipAdresse?.slice(0, 100) ?? null,
          userAgent: contexte.userAgent?.slice(0, 1000) ?? null,
          idUtilisateur: utilisateur.id,
          idStructure: utilisateur.idStructure,
        },
      });
    }
  });

  // S1c : un appareil jamais vu previent le titulaire. Ne fait jamais
  // echouer la connexion.
  await reconnaitreAppareil(utilisateur.id, contexte.jetonAppareil, contexte);

  return tokenPair;
}

function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export async function register(dto: RegisterDto, contexte: ContexteConnexion = {}): Promise<TokenPair> {
  const existingTel = await prisma.utilisateur.findUnique({ where: { telephone: dto.telephone } });
  if (existingTel) throw new ConflictError('Ce numero de telephone est deja utilise');

  if (dto.email) {
    const existingEmail = await prisma.utilisateur.findUnique({ where: { email: dto.email } });
    if (existingEmail) throw new ConflictError('Cette adresse email est deja utilisee');
  }

  // 2026-12-06 : la date, le sexe et la prefecture viennent du patient ;
  // le serveur n'invente plus rien (01/01/2000, M, Conakry jusqu'ici).
  const dateNaissance = lireDateNaissance(dto.dateNaissance, new Date());
  // S1b : 8 caracteres, ni courant, ni fait du numero ou du nom.
  assertMotDePasseConforme(dto.motDePasse, Role.PATIENT, dto);
  const motDePasseHash = await hashPassword(dto.motDePasse);

  const utilisateur = await prisma.$transaction(async (tx) => {
    const user = await tx.utilisateur.create({
      data: {
        telephone: dto.telephone,
        email: dto.email ?? null,
        motDePasseHash,
        prenom: dto.prenom,
        nom: dto.nom,
        role: Role.PATIENT,
      },
    });

    const patient = await tx.patientProfile.create({
      data: {
        idUtilisateur: user.id,
        dateNaissance,
        sexe: dto.sexe,
        prefecture: dto.prefecture,
      },
    });

    await initialiserConsentementsParDefaut(tx, patient.id, user.id);

    return user;
  });

  return createSessionTokens(utilisateur, contexte);
}

export async function login(dto: LoginDto, contexte: ContexteConnexion = {}): Promise<LoginResult> {
  const identifiant = dto.identifiant.trim();
  const isEmail = identifiant.includes('@');

  const utilisateur = await prisma.utilisateur.findUnique({
    where: isEmail ? { email: identifiant.toLowerCase() } : { telephone: identifiant },
  });

  if (!utilisateur || !utilisateur.estActif) {
    await verifierContreUnHachageFictif(dto.motDePasse);
    await enregistrerEvenementConnexion(
      TypeEvenementConnexion.ECHEC_AUTHENTIFICATION,
      contexte,
      utilisateur ?? undefined,
      identifiant,
    );
    throw new UnauthorizedError('Identifiants invalides');
  }

  // S1b : un compte bloque refuse tout mot de passe, meme le bon, sans le
  // verifier (le meme calcul est fait, pour le meme temps de reponse).
  if (utilisateur.bloqueJusquA && utilisateur.bloqueJusquA > new Date()) {
    await verifierContreUnHachageFictif(dto.motDePasse);
    await enregistrerEvenementConnexion(TypeEvenementConnexion.ECHEC_AUTHENTIFICATION, contexte, utilisateur, identifiant);
    throw compteBloque(utilisateur.bloqueJusquA);
  }

  const valid = await verifyPassword(dto.motDePasse, utilisateur.motDePasseHash);
  if (!valid) {
    await enregistrerEvenementConnexion(
      TypeEvenementConnexion.ECHEC_AUTHENTIFICATION,
      contexte,
      utilisateur,
      identifiant,
    );
    const bloque = await noterEchecConnexion(utilisateur);
    if (bloque) throw compteBloque(bloque);
    throw new UnauthorizedError('Identifiants invalides');
  }

  // V2 : un compte ne se connecte que dans son espace, avant tout code envoye.
  //
  // **Hors de son espace, la reponse est celle d'un mot de passe faux**
  // (2026-12-14) : meme message, meme code, et l'essai compte dans le
  // blocage. Un refus a part (« votre compte se connecte sur... ») disait a
  // qui essayait des mots de passe sur le site public qu'il avait trouve le
  // bon, que le compte etait celui d'un professionnel, et ou aller. Le
  // professionnel connait son adresse : on la lui donne, pas l'ecran.
  //
  // Le controle vient donc **avant** la remise a zero des compteurs : un bon
  // mot de passe tape a la mauvaise porte ne doit pas effacer les essais
  // rates.
  if (!roleDansLEspace(contexte.espace ?? null, utilisateur.role)) {
    await enregistrerEvenementConnexion(TypeEvenementConnexion.ECHEC_AUTHENTIFICATION, contexte, utilisateur, identifiant);
    const bloque = await noterEchecConnexion(utilisateur);
    if (bloque) throw compteBloque(bloque);
    throw new UnauthorizedError('Identifiants invalides');
  }

  // Le bon mot de passe remet les compteurs a zero. S1d : sauf pour un compte
  // qui a encore son code d'application a donner. Les codes faux comptent
  // alors dans le blocage, et rien ne doit l'effacer avant le bon code :
  // sinon, qui connait le mot de passe essaierait des codes sans fin.
  // 2026-12-28 : l'admin de structure, selon l'interrupteur du super admin.
  const attendCodeApplication = utilisateur.twoFaActive && (await codeApplicationExige(utilisateur.role, undefined, utilisateur.idStructure));
  if (!attendCodeApplication && (utilisateur.echecsConnexion > 0 || utilisateur.niveauBlocage > 0 || utilisateur.bloqueJusquA)) {
    await prisma.utilisateur.update({ where: { id: utilisateur.id }, data: COMPTEURS_BLOCAGE_A_ZERO });
  }

  // Les livreurs de Conakry n'ont pas toujours d'adresse professionnelle :
  // leur telephone + mot de passe suffit, comme pour les patients. Le mot de
  // passe temporaire doit etre change a la premiere connexion, leur compte
  // peut etre desactive par l'administration et la limitation des tentatives
  // reste active. Cette exception n'ajoute pas de second facteur.
  if (utilisateur.role === Role.PATIENT || utilisateur.role === Role.LIVREUR) {
    return createSessionTokens(utilisateur, contexte);
  }

  if (!isEmail) {
    await enregistrerEvenementConnexion(
      TypeEvenementConnexion.ECHEC_AUTHENTIFICATION,
      contexte,
      utilisateur,
      identifiant,
    );
    throw new ValidationError('Les utilisateurs du systeme doivent se connecter avec leur email professionnel');
  }

  if (!utilisateur.email) {
    await enregistrerEvenementConnexion(
      TypeEvenementConnexion.ECHEC_AUTHENTIFICATION,
      contexte,
      utilisateur,
      identifiant,
    );
    throw new ValidationError('Aucune adresse email n est associee a ce compte. Contactez un administrateur');
  }

  const expireLe = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);

  await prisma.authOtp.deleteMany({
    where: {
      idUtilisateur: utilisateur.id,
      OR: [
        { utiliseLe: { not: null } },
        { expireLe: { lt: new Date() } },
      ],
    },
  });

  // S1d : un compte du back-office dont le code d'application est en place
  // ne recoit plus de code par courriel. Le defi ouvert ici prouve que le mot
  // de passe etait bon ; le code de l'application (ou un code de secours) le
  // ferme, avec le meme nombre d'essais. Tant que le code n'est pas en place,
  // le courriel sert une derniere fois, pour aller jusqu'a la mise en place.
  if (attendCodeApplication) {
    await prisma.authOtp.create({
      data: {
        idUtilisateur: utilisateur.id,
        codeHash: '',
        methode: 'APPLICATION',
        expireLe,
        maxTentatives: OTP_MAX_ATTEMPTS,
      },
    });
    return {
      requiresOtp: true,
      methode: 'APPLICATION',
      email: utilisateur.email,
      expiresInMinutes: OTP_TTL_MINUTES,
      message: 'Tapez le code a 6 chiffres de votre application',
    };
  }

  const code = generateOtpCode();
  const codeHash = await hashPassword(code);

  const otp = await prisma.authOtp.create({
    data: {
      idUtilisateur: utilisateur.id,
      codeHash,
      expireLe,
      maxTentatives: OTP_MAX_ATTEMPTS,
    },
  });

  let devOtp: string | undefined;

  try {
    await envoyerOtpConnexion({
      destinataire: utilisateur.email,
      prenomNom: `${utilisateur.prenom} ${utilisateur.nom}`,
      code,
      expireDansMinutes: OTP_TTL_MINUTES,
      langue: langueDe(utilisateur),
    });
  } catch (error: unknown) {
    logger.error('[AUTH OTP] Envoi email echoue', {
      email: utilisateur.email,
      error: error instanceof Error ? error.message : error,
    });

    if (!canUseDevOtpFallback()) {
      await prisma.authOtp.deleteMany({ where: { id: otp.id } });
      throw new AppError("Mot de passe correct, mais l'envoi du code OTP a echoue. Verifiez l'email du compte ou reessayez", 503);
    }

    devOtp = code;
    logger.debug(`[AUTH OTP DEV] Code OTP pour ${masquerAdresse(utilisateur.email ?? '')}: ${code}`);
  }

  return {
    requiresOtp: true,
    email: utilisateur.email,
    expiresInMinutes: OTP_TTL_MINUTES,
    message: devOtp
      ? "L'envoi email OTP a echoue. Mode developpement actif: utilisez le code affiche dans la console backend"
      : 'Un code OTP de 6 chiffres a ete envoye a votre adresse email',
    ...(devOtp ? { devOtp } : {}),
  };
}

export async function verifyLoginOtp(
  dto: VerifyLoginOtpDto,
  contexte: ContexteConnexion = {},
): Promise<TokenPair> {
  const email = dto.email.trim().toLowerCase();
  const utilisateur = await prisma.utilisateur.findUnique({
    where: { email },
  });

  if (!utilisateur || !utilisateur.estActif || utilisateur.role === Role.PATIENT) {
    await enregistrerEvenementConnexion(
      TypeEvenementConnexion.ECHEC_CODE,
      contexte,
      utilisateur ?? undefined,
      email,
    );
    throw codeConnexionInvalide();
  }

  const otp = await prisma.authOtp.findFirst({
    where: {
      idUtilisateur: utilisateur.id,
      utiliseLe: null,
    },
    orderBy: { creeLe: 'desc' },
  });

  if (!otp) throw codeConnexionInvalide();

  if (otp.expireLe < new Date()) {
    await prisma.authOtp.update({ where: { id: otp.id }, data: { utiliseLe: new Date() } });
    throw new ValidationError('Code OTP expire. Veuillez relancer la connexion');
  }

  if (otp.tentatives >= otp.maxTentatives) {
    throw new ValidationError('Nombre maximum de tentatives atteint. Veuillez relancer la connexion');
  }

  // S1d : un compte bloque par des codes faux attend, meme avec le bon code.
  if (otp.methode === 'APPLICATION' && utilisateur.bloqueJusquA && utilisateur.bloqueJusquA > new Date()) {
    throw compteBloque(utilisateur.bloqueJusquA);
  }

  // L'essai est compte avant de verifier le code, en une seule ecriture
  // conditionnelle (2026-12-26). Lire le compteur, verifier, puis l'ecrire
  // laissait des essais envoyes en meme temps lire tous le meme compteur :
  // vingt codes tentes au lieu de cinq. La base tranche, pas la lecture.
  const reserve = await prisma.authOtp.updateMany({
    where: { id: otp.id, utiliseLe: null, tentatives: { lt: otp.maxTentatives } },
    data: { tentatives: { increment: 1 } },
  });
  if (reserve.count === 0) {
    throw new ValidationError('Nombre maximum de tentatives atteint. Veuillez relancer la connexion');
  }

  const isValid = otp.methode === 'APPLICATION'
    ? await verifierSecondFacteur(utilisateur, dto.code)
    : await verifyPassword(dto.code, otp.codeHash);
  if (!isValid) {
    await enregistrerEvenementConnexion(
      TypeEvenementConnexion.ECHEC_CODE,
      contexte,
      utilisateur,
      email,
    );
    // L'essai est deja compte. Le code se ferme des que la base atteint le
    // plafond, quel que soit l'essai qui l'y a porte.
    const nextAttempts = otp.tentatives + 1;
    await prisma.authOtp.updateMany({
      where: { id: otp.id, utiliseLe: null, tentatives: { gte: otp.maxTentatives } },
      data: { utiliseLe: new Date() },
    });

    // S1d : un code d'application faux compte comme un mot de passe faux.
    if (otp.methode === 'APPLICATION') {
      const bloque = await noterEchecConnexion(utilisateur);
      if (bloque) {
        await prisma.authOtp.update({ where: { id: otp.id }, data: { utiliseLe: new Date() } });
        throw compteBloque(bloque);
      }
    }

    const remaining = otp.maxTentatives - nextAttempts;
    if (remaining <= 0) {
      throw new ValidationError('Code OTP incorrect. Nombre maximum de tentatives atteint. Veuillez relancer la connexion');
    }

    throw new ValidationError(`Code OTP incorrect. Il vous reste ${remaining} tentative(s)`);
  }

  await prisma.authOtp.update({
    where: { id: otp.id },
    data: { utiliseLe: new Date() },
  });

  // S1d : le bon code de l'application acheve la connexion ; c'est lui, et
  // non le mot de passe seul, qui remet les compteurs a zero.
  if (otp.methode === 'APPLICATION' && (utilisateur.echecsConnexion > 0 || utilisateur.niveauBlocage > 0 || utilisateur.bloqueJusquA)) {
    await prisma.utilisateur.update({ where: { id: utilisateur.id }, data: COMPTEURS_BLOCAGE_A_ZERO });
  }

  // L'espace est verifie une fois le code juste : avant, il disait le role
  // d'une adresse a qui ne connaissait ni le mot de passe ni le code.
  verifierEspace(contexte.espace ?? null, utilisateur.role);

  return createSessionTokens(utilisateur, contexte);
}

export async function logout(
  sessionId: string,
  userId?: string,
  contexte: ContexteConnexion = {},
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const session = await tx.session.findUnique({
      where: { id: sessionId },
      include: { utilisateur: { select: { id: true, idStructure: true } } },
    });
    if (session && (!userId || session.idUtilisateur === userId) && session.utilisateur.idStructure) {
      await tx.evenementConnexion.create({
        data: {
          type: TypeEvenementConnexion.DECONNEXION,
          ipAdresse: contexte.ipAdresse?.slice(0, 100) ?? null,
          userAgent: contexte.userAgent?.slice(0, 1000) ?? null,
          idUtilisateur: session.utilisateur.id,
          idStructure: session.utilisateur.idStructure,
        },
      });
    }
    await tx.session.deleteMany({ where: { id: sessionId } });
  });
}

export async function refreshTokens(refreshToken: string, espace: EspacePlateforme | null = null): Promise<TokenPair> {
  // Signature et type d'abord : la recherche en base seule ne prouvait pas
  // que le jeton soumis etait un jeton de rafraichissement.
  verifyRefreshToken(refreshToken);

  const session = await prisma.session.findUnique({
    where: { refreshToken },
    include: { utilisateur: true },
  });
  if (!session || session.expireLe < new Date()) throw new UnauthorizedError('Session expiree ou invalide');
  if (!session.utilisateur.estActif) throw new UnauthorizedError('Utilisateur desactive');

  const sessionId = randomUUID();
  verifierEspace(espace, session.utilisateur.role);
  const tokenPair = generateTokenPair({
    userId: session.utilisateur.id,
    role: session.utilisateur.role,
    sessionId,
  });

  // S1a : l'ancienne session est retiree et la nouvelle creee d'un seul
  // geste. Deux renouvellements simultanes avec le meme jeton (deux onglets)
  // n'en ouvrent plus qu'un : le second recoit « session expiree », pas une
  // erreur 500, et ne laisse pas une session de trop.
  await prisma.$transaction(async (tx) => {
    const retiree = await tx.session.deleteMany({ where: { id: session.id, refreshToken } });
    if (retiree.count === 0) throw new UnauthorizedError('Session expiree ou invalide');
    await tx.session.create({
      data: {
        id: sessionId,
        refreshToken: tokenPair.refreshToken,
        expireLe: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
        idUtilisateur: session.utilisateur.id,
        ipAdresse: session.ipAdresse,
        userAgent: session.userAgent,
        // S1c : la connexion d'origine reste la meme d'un renouvellement a l'autre.
        ouverteLe: session.ouverteLe,
      },
    });
  });

  return tokenPair;
}

export async function getMe(userId: string, sessionId?: string) {
  const utilisateur = await prisma.utilisateur.findUnique({
    where: { id: userId },
    select: {
      id: true,
      telephone: true,
      email: true,
      prenom: true,
      nom: true,
      role: true,
      pharmacienProfile: { select: { roleOfficine: true } },
      langue: true,
      photoUrl: true,
      estActif: true,
      doitChangerMotDePasse: true,
      // L'ecran verrouille le nom d'un professionnel dont l'ordre est verifie.
      ordreVerifieLe: true,
      creeLe: true,
      modifieLe: true,
      twoFaActive: true,
      idStructure: true,
      // 2026-12-30 : la connexion Google des patients.
      googleSub: true,
      motDePasseChoisi: true,
    },
  });
  if (!utilisateur) throw new NotFoundError('Utilisateur non trouve');
  const { pharmacienProfile, twoFaActive, idStructure, googleSub, ...profil } = utilisateur;
  // 2026-12-28 : l'ecran suit la meme regle que l'API, pour cette session.
  const session = sessionId && (profil.role === ROLE_CODE_APPLICATION_SUR_DEMANDE || estPersonnelCodeApplication(profil.role))
    ? await prisma.session.findUnique({ where: { id: sessionId }, select: { ouverteLe: true } })
    : null;
  const exige = await codeApplicationExige(profil.role, session?.ouverteLe, idStructure);
  // Sa structure (nom, logo) et ses couleurs : l'interface les prend des la
  // connexion, a la place de celles de la plateforme.
  const espace = await espaceDeLUtilisateur(userId);
  return {
    ...profil,
    roleOfficine: pharmacienProfile?.roleOfficine ?? null,
    // S1d : le back-office sans code d'application est conduit a sa mise en place.
    codeApplicationActif: twoFaActive,
    // Lie ou non, jamais l'identifiant Google lui-meme.
    googleLie: googleSub !== null,
    codeApplicationExige: exige,
    codeApplicationPersonnelDisponible: await securitePersonnelDisponible(profil.role),
    paletteStructure: espace.palette,
    structure: espace.structure,
  };
}

/**
 * Changer son mot de passe. S1a (2026-12-06) : **les autres sessions sont
 * fermees**, comme apres « mot de passe oublie ». Celui qui change son mot de
 * passe parce qu'on le lui a vole met dehors le voleur ; seule la session d'ou
 * vient la demande reste ouverte.
 */
export async function changerMotDePasse(userId: string, dto: {
  ancienMotDePasse?: string;
  nouveauMotDePasse: string;
}, sessionCourante?: string): Promise<void> {
  const utilisateur = await prisma.utilisateur.findUnique({ where: { id: userId } });
  if (!utilisateur) throw new NotFoundError('Utilisateur non trouve');

  // 2026-12-30 : un patient cree par Google n'a pas d'ancien mot de passe a
  // donner ; il choisit le premier.
  if (!utilisateur.doitChangerMotDePasse && utilisateur.motDePasseChoisi !== false) {
    if (!dto.ancienMotDePasse) throw new ValidationError("L'ancien mot de passe est obligatoire");
    const valid = await verifyPassword(dto.ancienMotDePasse, utilisateur.motDePasseHash);
    if (!valid) throw new UnauthorizedError('Ancien mot de passe incorrect');
  }

  assertMotDePasseConforme(dto.nouveauMotDePasse, utilisateur.role, utilisateur);

  const motDePasseHash = await hashPassword(dto.nouveauMotDePasse);
  await prisma.$transaction(async (tx) => {
    await tx.utilisateur.update({
      where: { id: userId },
      data: { motDePasseHash, doitChangerMotDePasse: false, motDePasseChoisi: true, ...COMPTEURS_BLOCAGE_A_ZERO },
    });
    await tx.session.deleteMany({
      where: { idUtilisateur: userId, ...(sessionCourante ? { id: { not: sessionCourante } } : {}) },
    });
  });
}

// ── Mot de passe oublie (2026-11-23) ──────────────────────────────
// Un code a 6 chiffres part par courriel, sans lien. Le bon code ouvre un
// jeton de courte duree, qui sert a choisir le nouveau mot de passe
// (`reinitialiserMotDePasse`, inchangee). Le code prouve l'acces a la boite
// aux lettres, comme le lien d'avant ; mais il se tape sur n'importe quel
// appareil, et une messagerie qui ouvre les liens d'elle-meme ne peut pas le
// consommer.
const RESET_CODE_TTL_MINUTES = 15;
const RESET_CODE_MAX_TENTATIVES = 5;
const RESET_JETON_TTL_MINUTES = 10;

function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Un seul message pour tout echec du code : compte inconnu, pas de demande,
 * code faux, expire ou trop essaye. Rien ne dit si l'adresse a un compte.
 */
function codeResetInvalide(): AppError {
  return new AppError(
    'Code incorrect ou expire. Verifiez le code recu, ou demandez-en un nouveau.',
    400,
    true,
    { code: 'CODE_RESET_INVALIDE' },
  );
}

function jetonResetInvalide(message: string): AppError {
  return new AppError(message, 400, true, { code: 'JETON_RESET_INVALIDE' });
}

export interface DemandeResetResultat {
  expireDansMinutes: number;
  /** En developpement seulement, quand le courriel n'a pas pu partir. */
  devCode?: string;
}

export async function demanderResetMotDePasse(dto: ForgotPasswordDto): Promise<DemandeResetResultat> {
  const reponse: DemandeResetResultat = { expireDansMinutes: RESET_CODE_TTL_MINUTES };
  const utilisateur = await prisma.utilisateur.findUnique({
    where: { email: dto.email.trim().toLowerCase() },
  });

  // Ne jamais révéler si l'email existe — même réponse dans tous les cas.
  // S1a : et dans le meme temps. Le hachage du code est remplace par un
  // calcul de meme cout, et l'envoi du courriel n'est plus attendu (voir
  // plus bas) : sa duree trahissait l'existence du compte.
  if (!utilisateur || !utilisateur.estActif || !utilisateur.email) {
    await verifierContreUnHachageFictif(dto.email);
    return reponse;
  }

  // Une seule demande en cours par compte : un nouveau code remplace l'ancien
  await prisma.motDePasseReset.deleteMany({ where: { idUtilisateur: utilisateur.id } });

  const code = generateOtpCode();
  await prisma.motDePasseReset.create({
    data: {
      idUtilisateur: utilisateur.id,
      codeHash: await hashPassword(code),
      expireLe: new Date(Date.now() + RESET_CODE_TTL_MINUTES * 60 * 1000),
    },
  });

  const destinataire = utilisateur.email;
  const envoi = Promise.resolve().then(() => envoyerEmailResetMotDePasse({
    destinataire,
    prenomNom:          `${utilisateur.prenom} ${utilisateur.nom}`,
    code,
    expireDansMinutes:  RESET_CODE_TTL_MINUTES,
    langue:             langueDe(utilisateur),
  })).then(
    () => true,
    (error: unknown) => {
      // On ne re-throw pas — on ne veut pas révéler l'échec à l'appelant.
      logger.error('[RESET PWD] Envoi email echoue', {
        email: destinataire,
        error: error instanceof Error ? error.message : error,
      });
      return false;
    },
  );

  // En developpement, le code revient a l'ecran si le courriel n'est pas
  // parti, comme pour la connexion : il faut donc attendre l'envoi. En
  // production, la reponse part sans l'attendre.
  if (canUseDevOtpFallback() && !(await envoi)) return { ...reponse, devCode: code };
  return reponse;
}

export interface CodeResetVerifie {
  /** A presenter a `reinitialiserMotDePasse`. */
  jeton: string;
  expireDansMinutes: number;
}

export async function verifierCodeReset(dto: { email: string; code: string }): Promise<CodeResetVerifie> {
  const utilisateur = await prisma.utilisateur.findUnique({
    where: { email: dto.email.trim().toLowerCase() },
    select: { id: true, estActif: true },
  });
  if (!utilisateur || !utilisateur.estActif) throw codeResetInvalide();

  const demande = await prisma.motDePasseReset.findFirst({
    where: { idUtilisateur: utilisateur.id, utiliseLe: null, tokenHash: null, codeHash: { not: null } },
    orderBy: { creeLe: 'desc' },
  });
  if (!demande?.codeHash) throw codeResetInvalide();

  if (demande.expireLe < new Date()) {
    await prisma.motDePasseReset.update({ where: { id: demande.id }, data: { utiliseLe: new Date() } });
    throw codeResetInvalide();
  }

  // L'essai est compte avant la verification, et en une seule ecriture
  // conditionnelle : deux essais simultanes ne depassent pas la limite.
  const reserve = await prisma.motDePasseReset.updateMany({
    where: { id: demande.id, utiliseLe: null, tentatives: { lt: RESET_CODE_MAX_TENTATIVES } },
    data: { tentatives: { increment: 1 } },
  });
  if (reserve.count === 0) throw codeResetInvalide();

  if (!(await verifyPassword(dto.code, demande.codeHash))) {
    if (demande.tentatives + 1 >= RESET_CODE_MAX_TENTATIVES) {
      await prisma.motDePasseReset.update({ where: { id: demande.id }, data: { utiliseLe: new Date() } });
    }
    throw codeResetInvalide();
  }

  // Le code ne sert qu'une fois : il cede la place au jeton.
  const jeton = randomBytes(32).toString('hex');
  await prisma.motDePasseReset.update({
    where: { id: demande.id },
    data: {
      codeHash: null,
      tokenHash: hashResetToken(jeton),
      expireLe: new Date(Date.now() + RESET_JETON_TTL_MINUTES * 60 * 1000),
    },
  });
  return { jeton, expireDansMinutes: RESET_JETON_TTL_MINUTES };
}

export async function reinitialiserMotDePasse(dto: ResetPasswordDto): Promise<void> {
  const tokenHash = hashResetToken(dto.token);

  const resetRecord = await prisma.motDePasseReset.findUnique({ where: { tokenHash } });

  // Un code propre a ces erreurs : l'ecran distingue « recommencez la
  // demande » d'un mot de passe refuse par la regle (meme statut 400).
  if (!resetRecord || resetRecord.utiliseLe !== null) {
    throw jetonResetInvalide('Demande de réinitialisation invalide ou déjà utilisée');
  }

  if (resetRecord.expireLe < new Date()) {
    throw jetonResetInvalide('Demande de réinitialisation expirée. Veuillez en faire une nouvelle.');
  }

  // La regle depend du compte : le lien ne dit pas a qui il appartient.
  const titulaire = await prisma.utilisateur.findUnique({
    where: { id: resetRecord.idUtilisateur },
    select: { role: true, telephone: true, prenom: true, nom: true, email: true },
  });
  if (!titulaire) throw jetonResetInvalide('Demande de réinitialisation invalide ou déjà utilisée');
  assertMotDePasseConforme(dto.nouveauMotDePasse, titulaire.role, titulaire);

  const motDePasseHash = await hashPassword(dto.nouveauMotDePasse);

  await prisma.$transaction(async (tx) => {
    // S1b : « mot de passe oublie » leve aussi un blocage en cours.
    await tx.utilisateur.update({
      where: { id: resetRecord.idUtilisateur },
      data: { motDePasseHash, doitChangerMotDePasse: false, motDePasseChoisi: true, ...COMPTEURS_BLOCAGE_A_ZERO },
    });

    await tx.motDePasseReset.update({
      where: { id: resetRecord.id },
      data: { utiliseLe: new Date() },
    });

    // Invalider toutes les sessions actives (forcer re-connexion)
    await tx.session.deleteMany({ where: { idUtilisateur: resetRecord.idUtilisateur } });
  });
}

export async function updateProfil(userId: string, dto: {
  prenom?: string;
  nom?: string;
  email?: string;
  telephone?: string;
  photoUrl?: string;
}): Promise<void> {
  // La fenetre « Mon profil » est commune a tous les roles : pour un patient,
  // elle tient la meme regle que son espace (nom fige une fois verifie, R15).
  await assertNomModifiableParLePatient(userId, { prenom: dto.prenom, nom: dto.nom });
  // Et pour un professionnel : nom fige une fois son ordre verifie.
  await assertNomModifiableParLeProfessionnel(userId, { prenom: dto.prenom, nom: dto.nom });
  if (dto.email) {
    const existing = await prisma.utilisateur.findFirst({
      where: { email: dto.email, NOT: { id: userId } },
    });
    if (existing) throw new ConflictError('Cette adresse email est deja utilisee');
  }
  // Le numero est la cle du compte : il ne change plus ici, sans preuve, mais
  // par le parcours dedie (mot de passe, puis code a l'adresse e-mail du compte - voir
  // telephone.service.ts). Renvoyer le meme numero avec le reste du
  // formulaire reste sans effet.
  const { telephone, ...reste } = dto;
  if (telephone !== undefined) {
    const actuel = await prisma.utilisateur.findUnique({ where: { id: userId }, select: { telephone: true } });
    if (telephone.trim() !== actuel?.telephone) {
      throw new ValidationError('Le numero de telephone se change avec votre mot de passe et un code envoye a votre adresse e-mail');
    }
  }

  await prisma.utilisateur.update({ where: { id: userId }, data: reste });
}
