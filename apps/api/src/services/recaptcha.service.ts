// services/recaptcha.service.ts — la case « Je ne suis pas un robot »
// (Google reCAPTCHA v2), sur l'inscription, la connexion, le mot de passe
// oublie et le formulaire de contact.
//
// Le navigateur obtient un jeton de Google quand la personne coche la case ;
// il l'envoie dans l'en-tete X-Recaptcha. L'API demande a Google si ce jeton
// est bon (siteverify). Un jeton ne sert qu'une fois et vit deux minutes.
//
// Trois regles :
//   - les deux cles absentes (developpement, tests) : rien n'est verifie, et
//     le site n'affiche pas la case. Une seule des deux : pareil, pour ne pas
//     bloquer tout le monde (une case sans cle secrete ne prouve rien, une cle
//     secrete sans case refuserait chaque connexion) ;
//   - Google repond « non » : la demande est refusee ;
//   - Google ne repond pas (reseau, panne) : la demande passe, et le journal
//     le note. Les limites de requetes protegent encore ces adresses ; une
//     panne chez Google ne doit pas fermer la plateforme.
import { env } from '../config/env';
import { logger } from '../config/logger';

const ADRESSE_VERIFICATION = 'https://www.google.com/recaptcha/api/siteverify';
const DELAI_MS = 5_000;
/** Un jeton reCAPTCHA fait quelques centaines de caracteres. */
export const LONGUEUR_MAX_JETON = 4_000;

export type ResultatRecaptcha = 'INACTIF' | 'BON' | 'REFUSE' | 'INDISPONIBLE';

/** La case est en service quand les deux cles sont renseignees. */
export function recaptchaActif(): boolean {
  return Boolean(env.RECAPTCHA_SITE_KEY && env.RECAPTCHA_SECRET_KEY);
}

/** La cle de site, publique : le navigateur en a besoin pour afficher la case. */
export function cleSiteRecaptcha(): string | null {
  return recaptchaActif() ? env.RECAPTCHA_SITE_KEY! : null;
}

export async function verifierJeton(jeton: string | undefined, ip?: string): Promise<ResultatRecaptcha> {
  if (!recaptchaActif()) return 'INACTIF';
  if (!jeton || jeton.length > LONGUEUR_MAX_JETON) return 'REFUSE';

  const corps = new URLSearchParams({ secret: env.RECAPTCHA_SECRET_KEY!, response: jeton });
  if (ip) corps.set('remoteip', ip);

  try {
    const reponse = await fetch(ADRESSE_VERIFICATION, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: corps.toString(),
      signal: AbortSignal.timeout(DELAI_MS),
    });
    if (!reponse.ok) {
      logger.warn(`reCAPTCHA : Google a repondu ${reponse.status}, demande laissee passer`);
      return 'INDISPONIBLE';
    }
    const resultat = (await reponse.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (resultat.success === true) return 'BON';
    // Une cle secrete fausse se voit ici : on le dit dans le journal, sans la cle.
    const codes = resultat['error-codes'] ?? [];
    if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) {
      logger.error('reCAPTCHA : Google refuse la cle secrete (RECAPTCHA_SECRET_KEY) : verifiez-la dans Dokploy');
    }
    return 'REFUSE';
  } catch {
    logger.warn('reCAPTCHA : Google injoignable, demande laissee passer');
    return 'INDISPONIBLE';
  }
}
