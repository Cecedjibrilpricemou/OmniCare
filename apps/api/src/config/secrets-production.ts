// S3 (2026-12-07) : en production, l'API ne demarre pas avec un secret que
// n'importe qui connait.
//
// Le depot est public. Une cle de test recopiee dans Dokploy, c'est une cle
// publiee : avec le JWT_SECRET de la CI, on fabrique un jeton de super
// administrateur ; avec la DB_ENCRYPTION_KEY de la CI, on dechiffre la base.
// Mieux vaut un deploiement qui echoue qu'une plateforme ouverte.
//
// Les messages nomment la variable, jamais sa valeur.
import { createHash } from 'crypto';
import { EMPREINTES_DES_SECRETS_PUBLICS } from './secrets-publics';

/** Les secrets que l'API verifie, quand ils sont renseignes. */
export const SECRETS_VERIFIES = [
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'DB_ENCRYPTION_KEY',
  'MESSAGERIE_FICHIERS_KEY',
  'TURN_SECRET',
  'BREVO_ENTRANT_SECRET',
  'RECAPTCHA_SECRET_KEY',
] as const;

type Secrets = Partial<Record<(typeof SECRETS_VERIFIES)[number], string>>;

const empreinte = (v: string) => createHash('sha256').update(v).digest('hex');

/** Une valeur tiree au hasard a bien plus de 8 caracteres differents ; « 000…0 » ou « abcabc… », non. */
const CARACTERES_DIFFERENTS_MIN = 8;

/** Les problemes, sans aucune valeur ; vide si tout va bien. */
export function problemesDesSecrets(s: Secrets): string[] {
  const problemes: string[] = [];
  const vus = new Map<string, string>();
  for (const nom of SECRETS_VERIFIES) {
    const valeur = s[nom];
    if (!valeur) continue;
    if (EMPREINTES_DES_SECRETS_PUBLICS.has(empreinte(valeur))) {
      problemes.push(`${nom} est une valeur publiee dans le depot (exemple ou test) : generez-en une nouvelle.`);
    } else if (new Set(valeur).size < CARACTERES_DIFFERENTS_MIN) {
      problemes.push(`${nom} n'est pas tiree au hasard (trop peu de caracteres differents) : generez-en une nouvelle.`);
    }
    const autre = vus.get(valeur);
    if (autre) problemes.push(`${nom} est identique a ${autre} : chaque secret doit avoir sa propre valeur.`);
    else vus.set(valeur, nom);
  }
  return problemes;
}
