// Securite S1c (2026-12-06) : reconnaitre un appareil et le decrire.
import { createHash, randomBytes } from 'crypto';

/** Le cookie qui porte le jeton de l'appareil : aleatoire, 64 caracteres hexadecimaux. */
export const APPAREIL_COOKIE = 'bb_appareil';
const FORME_JETON = /^[a-f0-9]{64}$/;

/** Le jeton deja pose sur cet appareil, ou un nouveau. */
export function jetonAppareil(valeurDuCookie: unknown): string {
  if (typeof valeurDuCookie === 'string' && FORME_JETON.test(valeurDuCookie)) return valeurDuCookie;
  return randomBytes(32).toString('hex');
}

/** Seule l'empreinte est gardee en base : la base volee ne donne pas le cookie. */
export function empreinteAppareil(jeton: string): string {
  return createHash('sha256').update(`appareil-v1:${jeton}`).digest('hex');
}

/**
 * Le navigateur et le systeme, lus dans l'en-tete User-Agent. Une
 * description pour la personne (« Chrome sur Android »), pas une preuve :
 * l'en-tete se falsifie. L'ordre compte : Edge et Opera se disent aussi
 * Chrome, Chrome se dit aussi Safari.
 */
export function decrireAppareil(userAgent: string | null | undefined): { navigateur: string | null; systeme: string | null } {
  const ua = userAgent ?? '';
  const navigateur =
    /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : null;
  const systeme =
    /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Windows/.test(ua) ? 'Windows'
    : /CrOS/.test(ua) ? 'ChromeOS'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : null;
  return { navigateur, systeme };
}

/** « Chrome sur Android », « Firefox », « un appareil inconnu »... */
export function libelleAppareil(userAgent: string | null | undefined, langue: 'fr' | 'en' = 'fr'): string {
  const { navigateur, systeme } = decrireAppareil(userAgent);
  const sur = langue === 'en' ? 'on' : 'sur';
  if (navigateur && systeme) return `${navigateur} ${sur} ${systeme}`;
  return navigateur ?? systeme ?? (langue === 'en' ? 'an unknown device' : 'un appareil inconnu');
}
