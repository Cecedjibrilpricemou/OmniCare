// Securite S1d (2026-12-06) : le code a 6 chiffres des applications
// d'authentification (Google Authenticator, Microsoft Authenticator...).
//
// C'est la norme TOTP (RFC 6238) : une cle partagee une fois, par le QR code,
// puis un code calcule des deux cotes a partir de l'heure, qui change toutes
// les 30 secondes. Ecrit avec le module crypto de Node : pas de dependance de
// plus pour quelques lignes de calcul.
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

const ALPHABET_BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** La duree de vie d'un code, en secondes. */
export const PERIODE_TOTP = 30;
const CHIFFRES = 6;
/**
 * Un pas avant et un pas apres celui de l'heure du serveur : une horloge de
 * telephone en avance ou en retard d'une demi-minute, et le temps de taper.
 */
const TOLERANCE_PAS = 1;

export function encoderBase32(octets: Buffer): string {
  let bits = 0;
  let valeur = 0;
  let sortie = '';
  for (const octet of octets) {
    valeur = (valeur << 8) | octet;
    bits += 8;
    while (bits >= 5) {
      sortie += ALPHABET_BASE32[(valeur >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) sortie += ALPHABET_BASE32[(valeur << (5 - bits)) & 31];
  return sortie;
}

export function decoderBase32(texte: string): Buffer {
  const propre = texte.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let valeur = 0;
  const octets: number[] = [];
  for (const car of propre) {
    const index = ALPHABET_BASE32.indexOf(car);
    if (index < 0) throw new Error('Cle base32 invalide');
    valeur = (valeur << 5) | index;
    bits += 5;
    if (bits >= 8) {
      octets.push((valeur >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(octets);
}

/** Une cle neuve : 20 octets aleatoires (160 bits), en base32. */
export function genererCleTotp(): string {
  return encoderBase32(randomBytes(20));
}

/** Le pas de 30 secondes d'un instant. */
export function pasTotp(instant: Date = new Date()): number {
  return Math.floor(instant.getTime() / 1000 / PERIODE_TOTP);
}

/** Le code d'un pas (HOTP, RFC 4226, avec le pas comme compteur). */
export function codeTotp(cle: string, pas: number): string {
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(pas));
  const empreinte = createHmac('sha1', decoderBase32(cle)).update(compteur).digest();
  const decalage = empreinte[empreinte.length - 1] & 0x0f;
  const nombre = (empreinte.readUInt32BE(decalage) & 0x7fffffff) % 10 ** CHIFFRES;
  return nombre.toString().padStart(CHIFFRES, '0');
}

/**
 * Le pas auquel ce code correspond, ou null s'il ne correspond a aucun pas
 * acceptable. Le pas rendu sert a refuser qu'un meme code serve deux fois.
 */
export function verifierCodeTotp(cle: string, code: string, instant: Date = new Date()): number | null {
  const saisi = code.trim();
  if (!/^\d{6}$/.test(saisi)) return null;
  const maintenant = pasTotp(instant);
  for (let ecart = -TOLERANCE_PAS; ecart <= TOLERANCE_PAS; ecart += 1) {
    const pas = maintenant + ecart;
    if (timingSafeEqual(Buffer.from(codeTotp(cle, pas)), Buffer.from(saisi))) return pas;
  }
  return null;
}

/** Le lien que le QR code porte : l'application y lit la cle et le nom du compte. */
export function lienOtpauth(cle: string, emetteur: string, compte: string): string {
  const libelle = `${encodeURIComponent(emetteur)}:${encodeURIComponent(compte)}`;
  // encodeURIComponent et non URLSearchParams : ce dernier ecrit l'espace
  // « + », que certaines applications affichent tel quel.
  const parametres = [
    `secret=${cle}`,
    `issuer=${encodeURIComponent(emetteur)}`,
    'algorithm=SHA1',
    `digits=${CHIFFRES}`,
    `period=${PERIODE_TOTP}`,
  ].join('&');
  return `otpauth://totp/${libelle}?${parametres}`;
}

/** La cle par groupes de 4, plus facile a recopier a la main. */
export function cleLisible(cle: string): string {
  return cle.replace(/(.{4})/g, '$1 ').trim();
}
