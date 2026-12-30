// La connexion Google des patients (2026-12-30).
//
// **Patients seulement.** Google ouvre un compte patient deja lie, ou en cree
// un. Il n'ouvre jamais un compte de professionnel : celui-ci garde son code.
//
// **Jamais de liaison automatique par l'e-mail.** L'e-mail d'un patient n'a
// jamais ete verifie par OmniCare : quelqu'un a pu creer un compte avec
// l'adresse d'un autre. Lier tout seul ferait entrer cette personne, et ses
// donnees de sante, dans le compte de l'autre. Le patient qui a deja un
// compte se connecte avec son mot de passe, puis lie Google depuis son profil.
//
// **Rien n'est garde sur le serveur pendant l'aller-retour.** Un cookie
// chiffre (AES-GCM, la cle des donnees) porte l'etat de la demande, un autre
// l'identite Google le temps de finir l'inscription. Le second ne dit rien en
// clair, et ne vaut que 30 minutes.
//
// L'echange du code se fait de serveur a serveur, en HTTPS, avec le secret du
// client : le jeton d'identite vient alors de Google lui-meme, sa signature
// n'a pas a etre reverifiee (OpenID Connect, 3.1.3.7). On controle quand meme
// a qui il est destine, qui l'a emis, son expiration, et l'e-mail verifie.
import { randomBytes, timingSafeEqual } from 'crypto';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { AppError, ConflictError, NotFoundError } from '../utils/app-error';
import { decryptField, encryptField } from '../utils/encryption.utils';
import { hashPassword } from '../utils/password.utils';
import { createSessionTokens } from './auth.service';
import { initialiserConsentementsParDefaut } from './privacy.service';
import { lireDateNaissance } from './identite.service';
import type { TokenPair } from '../types/auth.types';
import type { Role } from '../config/generated/client/client';

export const COOKIE_GOOGLE = 'bb_google';
export const COOKIE_GOOGLE_INSCRIPTION = 'bb_google_inscription';
export const DUREE_ETAT_MS = 10 * 60 * 1000;
export const DUREE_INSCRIPTION_MS = 30 * 60 * 1000;

const AUTORISATION = 'https://accounts.google.com/o/oauth2/v2/auth';
const JETON = 'https://oauth2.googleapis.com/token';
const EMETTEURS = ['https://accounts.google.com', 'accounts.google.com'];

export type IntentionGoogle = 'connexion' | 'liaison';

export interface EtatGoogle {
  intention: IntentionGoogle;
  /** Le patient connecte qui lie son compte (liaison seulement). */
  userId?: string;
  /**
   * Le jeton de l'appareil, lu au depart. Son cookie est `SameSite=Strict` :
   * il ne revient pas avec le retour de Google, qui vient d'un autre site.
   * Sans lui, chaque connexion Google passerait pour un nouvel appareil, et
   * le patient recevrait une alerte a chaque fois.
   */
  appareil?: string;
}

export interface IdentiteGoogle {
  sub: string;
  email: string;
  prenom: string;
  nom: string;
}

export interface ContexteGoogle {
  ipAdresse?: string;
  userAgent?: string;
  jetonAppareil?: string;
}

/**
 * Un echec que la page sait dire. Le code part dans l'adresse de retour :
 * il ne contient jamais rien de personnel.
 */
export type CodeErreurGoogle =
  | 'indisponible'
  | 'annule'
  | 'expire'
  | 'echec'
  | 'email_non_verifie'
  | 'compte_existe'
  | 'compte_indisponible'
  | 'deja_lie';

export class ErreurGoogle extends Error {
  constructor(public readonly code: CodeErreurGoogle) {
    super(`Connexion Google : ${code}`);
  }
}

export type ResultatRetour =
  | { type: 'connecte'; jetons: TokenPair }
  | { type: 'inscription'; cookie: string }
  | { type: 'lie' }
  | { type: 'erreur'; code: CodeErreurGoogle };

function configuration() {
  const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret, GOOGLE_REDIRECT_URI: retour } = env as {
    GOOGLE_CLIENT_ID?: string;
    GOOGLE_CLIENT_SECRET?: string;
    GOOGLE_REDIRECT_URI?: string;
  };
  if (!id || !secret || !retour) throw new ErreurGoogle('indisponible');
  return { id, secret, retour };
}

function chiffrer(valeur: object): string {
  return encryptField(JSON.stringify(valeur));
}

/** Le contenu d'un de nos cookies, ou null s'il est absent, altere ou expire. */
function dechiffrer<T>(cookie: string | undefined): (T & { exp: number }) | null {
  if (!cookie) return null;
  try {
    const clair = decryptField(cookie);
    if (clair === cookie) return null; // pas chiffre par nous
    const valeur = JSON.parse(clair) as T & { exp: number };
    return typeof valeur.exp === 'number' && valeur.exp > Date.now() ? valeur : null;
  } catch {
    return null;
  }
}

function egaux(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** L'adresse de Google, et le cookie qui gardera l'etat de la demande. */
export function preparerRedirection(
  intention: IntentionGoogle,
  { userId, appareil }: { userId?: string; appareil?: string } = {},
): { url: string; cookie: string } {
  const { id, retour } = configuration();
  const nonce = randomBytes(24).toString('hex');
  const url = new URL(AUTORISATION);
  url.search = new URLSearchParams({
    client_id: id,
    redirect_uri: retour,
    response_type: 'code',
    scope: 'openid email profile',
    state: nonce,
    prompt: 'select_account',
  }).toString();
  const cookie = chiffrer({
    nonce,
    intention,
    ...(userId ? { userId } : {}),
    ...(appareil ? { appareil } : {}),
    exp: Date.now() + DUREE_ETAT_MS,
  });
  return { url: url.toString(), cookie };
}

/** L'etat de la demande, si le cookie et le `state` rendu par Google concordent. */
export function lireEtat(cookie: string | undefined, state: string | undefined): EtatGoogle {
  const etat = dechiffrer<EtatGoogle & { nonce: string }>(cookie);
  if (!etat || !state || !egaux(etat.nonce, state)) throw new ErreurGoogle('expire');
  return {
    intention: etat.intention,
    ...(etat.userId ? { userId: etat.userId } : {}),
    ...(etat.appareil ? { appareil: etat.appareil } : {}),
  };
}

function lireJeton(idToken: unknown): Record<string, unknown> {
  if (typeof idToken !== 'string') throw new ErreurGoogle('echec');
  const partie = idToken.split('.')[1];
  if (!partie) throw new ErreurGoogle('echec');
  try {
    return JSON.parse(Buffer.from(partie, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new ErreurGoogle('echec');
  }
}

function texte(valeur: unknown): string {
  return typeof valeur === 'string' ? valeur.trim().slice(0, 80) : '';
}

/** Echange le code contre l'identite Google, de serveur a serveur. */
export async function echangerCode(code: string): Promise<IdentiteGoogle> {
  const { id, secret, retour } = configuration();
  let reponse: Response;
  try {
    reponse = await fetch(JETON, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: retour, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ErreurGoogle('echec');
  }
  if (!reponse.ok) throw new ErreurGoogle('echec');
  const corps = (await reponse.json().catch(() => ({}))) as { id_token?: unknown };
  const charge = lireJeton(corps.id_token);

  const audience = Array.isArray(charge['aud']) ? charge['aud'] : [charge['aud']];
  if (!audience.includes(id)) throw new ErreurGoogle('echec');
  if (!EMETTEURS.includes(String(charge['iss']))) throw new ErreurGoogle('echec');
  if (typeof charge['exp'] !== 'number' || charge['exp'] * 1000 < Date.now()) throw new ErreurGoogle('echec');
  const sub = texte(charge['sub']);
  const email = texte(charge['email']).toLowerCase();
  if (!sub || !email) throw new ErreurGoogle('echec');
  if (charge['email_verified'] !== true && charge['email_verified'] !== 'true') throw new ErreurGoogle('email_non_verifie');

  let prenom = texte(charge['given_name']);
  let nom = texte(charge['family_name']);
  if (!prenom || !nom) {
    const morceaux = texte(charge['name']).split(/\s+/).filter(Boolean);
    prenom ||= morceaux[0] ?? '';
    nom ||= morceaux.slice(1).join(' ');
  }
  return { sub, email, prenom, nom };
}

type CompteGoogle = { id: string; role: Role; estActif: boolean; supprimeLe?: Date | null; bloqueJusquA?: Date | null; idStructure?: string | null };

function compteUtilisable(compte: CompteGoogle): boolean {
  return compte.role === ('PATIENT' as Role)
    && compte.estActif
    && !compte.supprimeLe
    && !(compte.bloqueJusquA && compte.bloqueJusquA > new Date());
}

/** Un compte qui porte deja cette adresse, quel qu'il soit. */
async function compteAvecEmail(email: string) {
  return prisma.utilisateur.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  });
}

/** Ce que fait le retour de Google : ouvrir la session, inscrire, ou lier. */
export async function traiterRetour(etat: EtatGoogle, identite: IdentiteGoogle, contexte: ContexteGoogle): Promise<ResultatRetour> {
  const lie = (await prisma.utilisateur.findUnique({ where: { googleSub: identite.sub } })) as CompteGoogle | null;

  if (etat.intention === 'liaison') {
    const patient = etat.userId
      ? ((await prisma.utilisateur.findUnique({ where: { id: etat.userId } })) as CompteGoogle | null)
      : null;
    if (!patient || !compteUtilisable(patient)) return { type: 'erreur', code: 'compte_indisponible' };
    if (lie && lie.id !== patient.id) return { type: 'erreur', code: 'deja_lie' };
    await prisma.utilisateur.update({ where: { id: patient.id }, data: { googleSub: identite.sub } });
    return { type: 'lie' };
  }

  if (lie) {
    if (!compteUtilisable(lie)) return { type: 'erreur', code: 'compte_indisponible' };
    return { type: 'connecte', jetons: await createSessionTokens(lie, contexte) };
  }

  if (await compteAvecEmail(identite.email)) return { type: 'erreur', code: 'compte_existe' };

  return { type: 'inscription', cookie: chiffrer({ ...identite, exp: Date.now() + DUREE_INSCRIPTION_MS }) };
}

/** L'identite Google en attente d'inscription, pour pre-remplir le formulaire. */
export function lireInscription(cookie: string | undefined): IdentiteGoogle {
  const valeur = dechiffrer<IdentiteGoogle>(cookie);
  if (!valeur) throw new AppError("La demande Google a expire. Recommencez avec « Continuer avec Google ».", 400, true, { code: 'GOOGLE_EXPIRE' });
  return { sub: valeur.sub, email: valeur.email, prenom: valeur.prenom, nom: valeur.nom };
}

export interface SaisieInscriptionGoogle {
  telephone: string;
  prenom: string;
  nom: string;
  dateNaissance: string;
  sexe: 'M' | 'F';
  prefecture: string;
}

/** Cree le patient lie a Google et ouvre sa session. Pas de mot de passe. */
export async function terminerInscription(
  cookie: string | undefined,
  saisie: SaisieInscriptionGoogle,
  contexte: ContexteGoogle,
): Promise<TokenPair> {
  const identite = lireInscription(cookie);

  if (await prisma.utilisateur.findUnique({ where: { telephone: saisie.telephone } })) {
    throw new ConflictError('Ce numero de telephone est deja utilise');
  }
  // Entre le retour de Google et maintenant, l'adresse ou le compte Google
  // ont pu servir ailleurs.
  if (await prisma.utilisateur.findUnique({ where: { googleSub: identite.sub } }) || await compteAvecEmail(identite.email)) {
    throw new ConflictError('Ce compte Google ou cette adresse e-mail a deja un compte. Connectez-vous.');
  }

  const dateNaissance = lireDateNaissance(saisie.dateNaissance, new Date());
  // Un mot de passe que personne ne connait : la colonne est obligatoire, et
  // la connexion par mot de passe reste fermee tant que le patient n'en a pas
  // choisi un.
  const motDePasseHash = await hashPassword(randomBytes(32).toString('hex'));

  const utilisateur = await prisma.$transaction(async (tx) => {
    const user = await tx.utilisateur.create({
      data: {
        telephone: saisie.telephone,
        email: identite.email,
        googleSub: identite.sub,
        motDePasseChoisi: false,
        motDePasseHash,
        prenom: saisie.prenom,
        nom: saisie.nom,
        role: 'PATIENT' as Role,
      },
    });
    const patient = await tx.patientProfile.create({
      data: { idUtilisateur: user.id, dateNaissance, sexe: saisie.sexe, prefecture: saisie.prefecture },
    });
    await initialiserConsentementsParDefaut(tx, patient.id, user.id);
    return user;
  });

  return createSessionTokens(utilisateur, contexte);
}

/** Detacher Google. Pas avant d'avoir un mot de passe : le patient ne pourrait plus entrer. */
export async function detacherGoogle(userId: string): Promise<void> {
  const utilisateur = await prisma.utilisateur.findUnique({ where: { id: userId } });
  if (!utilisateur) throw new NotFoundError('Utilisateur non trouve');
  if (!utilisateur.googleSub) return;
  if (!utilisateur.motDePasseChoisi) {
    throw new AppError("Choisissez d'abord un mot de passe : sans Google, c'est lui qui vous fera entrer.", 409, true, { code: 'MOT_DE_PASSE_A_CHOISIR' });
  }
  await prisma.utilisateur.update({ where: { id: userId }, data: { googleSub: null } });
}

