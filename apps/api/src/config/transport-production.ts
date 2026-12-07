// src/config/transport-production.ts
//
// S3, point 4 : en production, tout passe par HTTPS.
//
// Les cookies de connexion portent `Secure` en production : un site servi en
// clair ne peut deja pas se connecter. Ces regles le disent aussi pour les
// adresses que l'API recoit de Dokploy, ou une faute de frappe (`http://` au
// lieu de `https://`) passerait sinon inapercue :
//
//   - ALLOWED_ORIGINS : une origine en clair est **retiree**. Elle recevrait
//     les reponses de l'API avec les cookies de la personne connectee, alors
//     que n'importe qui sur le chemin peut modifier une page servie en clair.
//     `*` est retiree aussi : elle ne veut rien dire avec des cookies.
//   - FRONTEND_URL, PRO_URL, ADMIN_URL : `http://` est **remplace** par
//     `https://`. Ce sont des liens de courriel : le site ne marche qu'en
//     HTTPS, le lien en clair ne ferait qu'exposer la premiere visite.
//
// Jamais d'arret de l'API pour cela (lecon du 2026-11-22, voir
// adresse-facultative.ts) : un avertissement dans le journal de demarrage,
// et la correction. Les adresses locales (localhost, 127.0.0.1, ::1) restent
// permises en clair : un essai de l'image de production sur un poste.

/**
 * HSTS : le navigateur n'essaie plus jamais le site en clair pendant un an,
 * sous-domaines compris. Le meme en-tete est pose par nginx sur les pages
 * (apps/web/nginx.conf) ; un test verifie qu'ils disent la meme chose.
 */
export const HSTS = { maxAge: 31_536_000, includeSubDomains: true, preload: false } as const;

const HOTES_LOCAUX =new Set(['localhost', '127.0.0.1', '[::1]']);

function lire(adresse: string): URL | null {
  try {
    return new URL(adresse);
  } catch {
    return null;
  }
}

function estLocale(url: URL): boolean {
  return HOTES_LOCAUX.has(url.hostname) || url.hostname.endsWith('.localhost');
}

/** Les origines que le CORS peut accepter en production. */
export function originesSures(
  origines: string[],
  avertir: (message: string) => void,
): string[] {
  return origines.filter((origine) => {
    const url = lire(origine);
    if (url && url.protocol === 'https:') return true;
    if (url && url.protocol === 'http:' && estLocale(url)) return true;
    avertir(
      `ALLOWED_ORIGINS : « ${origine} » retiree (attendu : https://...). ` +
        'Une origine en clair recevrait les reponses de la personne connectee.',
    );
    return false;
  });
}

/** Une adresse de lien en production : `http://` devient `https://`. */
export function adresseSure(
  nom: string,
  adresse: string,
  avertir: (message: string) => void,
): string;
export function adresseSure(
  nom: string,
  adresse: string | undefined,
  avertir: (message: string) => void,
): string | undefined;
export function adresseSure(
  nom: string,
  adresse: string | undefined,
  avertir: (message: string) => void,
): string | undefined {
  if (!adresse) return adresse;
  const url = lire(adresse.trim());
  if (!url || url.protocol !== 'http:' || estLocale(url)) return adresse;
  const sure = adresse.trim().replace(/^http:/i, 'https:');
  avertir(`${nom} : « ${adresse} » remplacee par « ${sure} » (la production ne marche qu'en HTTPS).`);
  return sure;
}

type AdressesDuTransport = {
  ALLOWED_ORIGINS: string[];
  FRONTEND_URL: string;
  PRO_URL?: string;
  ADMIN_URL?: string;
};

/** Applique les deux regles a la configuration lue au demarrage. */
export function transportDeProduction<T extends AdressesDuTransport>(
  config: T,
  avertir: (message: string) => void,
): T {
  return {
    ...config,
    ALLOWED_ORIGINS: originesSures(config.ALLOWED_ORIGINS, avertir),
    FRONTEND_URL: adresseSure('FRONTEND_URL', config.FRONTEND_URL, avertir),
    PRO_URL: adresseSure('PRO_URL', config.PRO_URL, avertir),
    ADMIN_URL: adresseSure('ADMIN_URL', config.ADMIN_URL, avertir),
  };
}
