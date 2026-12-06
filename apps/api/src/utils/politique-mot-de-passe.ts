import { LONGUEUR_MIN_MOT_DE_PASSE_PATIENT, LONGUEUR_MIN_MOT_DE_PASSE_PROFESSIONNEL } from '@baobaoheath/shared-types';
import { ValidationError } from './app-error';
import { MOTS_DE_PASSE_COURANTS } from './mots-de-passe-courants';

/**
 * La longueur minimale d'un mot de passe, selon le compte.
 *
 * **12 caracteres pour tout compte qui n'est pas un patient.** Un medecin
 * ouvre les dossiers d'une structure, un pharmacien tient une caisse, un
 * administrateur national voit tout le pays.
 *
 * **8 pour un patient** (securite S1b, 2026-12-06 ; 6 avant). Il n'a pas de
 * code par courriel a la connexion : son mot de passe est sa seule
 * protection. Les mots de passe deja choisis restent valables ; la regle
 * vaut pour chaque nouveau mot de passe.
 *
 * Un role inconnu suit la regle la plus stricte : un role ajoute plus tard
 * ne doit pas heriter par oubli de la regle la plus faible.
 */
export const LONGUEUR_MIN_PATIENT = LONGUEUR_MIN_MOT_DE_PASSE_PATIENT;
export const LONGUEUR_MIN_PROFESSIONNEL = LONGUEUR_MIN_MOT_DE_PASSE_PROFESSIONNEL;

export function longueurMinimale(role: string): number {
  return role === 'PATIENT' ? LONGUEUR_MIN_PATIENT : LONGUEUR_MIN_PROFESSIONNEL;
}

/** Ce que l'on sait du titulaire : son mot de passe ne doit pas le contenir. */
export interface TitulaireMotDePasse {
  telephone?: string | null;
  prenom?: string | null;
  nom?: string | null;
  email?: string | null;
}

/** Minuscules, sans accents, lettres et chiffres seulement. */
export function normaliser(texte: string): string {
  return texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const RANGEES_CLAVIER = ['azertyuiop', 'qsdfghjklm', 'wxcvbn', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890', '0987654321'];

/** Une suite de chiffres qui monte ou descend de 1 : 2345678, 98765432. */
function suiteDeChiffres(s: string): boolean {
  if (!/^\d{4,}$/.test(s)) return false;
  const pas = Number(s[1]) - Number(s[0]);
  if (pas !== 1 && pas !== -1) return false;
  for (let i = 2; i < s.length; i++) if (Number(s[i]) - Number(s[i - 1]) !== pas) return false;
  return true;
}

/** Un motif court repete : aaaaaaaa, 12121212, abcabcabc. */
function motifRepete(s: string): boolean {
  for (let n = 1; n <= 3; n++) {
    if (s.length >= n * 2 && s.length % n === 0 && s.slice(0, n).repeat(s.length / n) === s) return true;
  }
  return false;
}

/**
 * Le mot de passe est-il de ceux qu'un pirate essaie en premier ? Le mot
 * lui-meme, ou ce mot suivi de quelques chiffres ou signes (« guinee224 »,
 * « Password1! »), ou une suite, une repetition, une rangee du clavier.
 */
export function estCourant(motDePasse: string): boolean {
  const s = normaliser(motDePasse);
  if (!s) return true;
  if (MOTS_DE_PASSE_COURANTS.has(s) || suiteDeChiffres(s) || motifRepete(s)) return true;
  if (RANGEES_CLAVIER.some((r) => s.length >= 6 && r.startsWith(s))) return true;
  // Le mot courant suivi de 1 a 4 chiffres : « motdepasse2024 ».
  const base = s.replace(/\d{1,4}$/, '');
  if (base !== s && base.length >= 3 && (MOTS_DE_PASSE_COURANTS.has(base) || motifRepete(base))) return true;
  // Des chiffres suivis d'un mot courant : « 123azerty ».
  const fin = s.replace(/^\d{1,4}/, '');
  return fin !== s && fin.length >= 4 && MOTS_DE_PASSE_COURANTS.has(fin);
}

/** Les 8 derniers chiffres du numero : avec ou sans indicatif, le meme numero. */
function contientLeNumero(s: string, telephone: string | null | undefined): boolean {
  const chiffres = (telephone ?? '').replace(/\D/g, '');
  if (chiffres.length < 8) return false;
  return s.includes(chiffres.slice(-8));
}

/**
 * Le nom, le prenom ou le debut de l'adresse : contenus dans le mot de passe
 * s'ils ont 4 lettres ou plus ; pour un nom court (« Bah »), seulement si le
 * mot de passe n'est que ce nom suivi de chiffres.
 */
function contientLeNom(s: string, titulaire: TitulaireMotDePasse): boolean {
  const morceaux = [titulaire.prenom, titulaire.nom, titulaire.email?.split('@')[0]]
    .flatMap((m) => (m ?? '').split(/[\s.\-_']+/))
    .map(normaliser)
    .filter((m) => m.length >= 3);
  const sansChiffres = s.replace(/\d+/g, '');
  return morceaux.some((m) => (m.length >= 4 ? s.includes(m) : sansChiffres === m));
}

/**
 * Refuse un nouveau mot de passe trop court, courant, ou fait du numero ou
 * du nom du titulaire. Un message clair a chaque fois : la personne sait
 * quoi changer.
 */
export function assertMotDePasseConforme(motDePasse: string, role: string, titulaire: TitulaireMotDePasse = {}): void {
  const minimum = longueurMinimale(role);
  if (motDePasse.length < minimum) {
    throw new ValidationError(`Le mot de passe doit contenir au moins ${minimum} caractères.`);
  }
  const s = normaliser(motDePasse);
  if (estCourant(motDePasse)) {
    throw new ValidationError('Ce mot de passe est trop courant : choisissez-en un plus difficile à deviner.');
  }
  if (contientLeNumero(s, titulaire.telephone)) {
    throw new ValidationError('Le mot de passe ne doit pas contenir votre numéro de téléphone.');
  }
  if (contientLeNom(s, titulaire)) {
    throw new ValidationError('Le mot de passe ne doit pas contenir votre nom, votre prénom ou votre adresse e-mail.');
  }
}
