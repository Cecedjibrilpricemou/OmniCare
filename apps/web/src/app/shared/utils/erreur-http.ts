// shared/utils/erreur-http.ts — A2 / B2 (2026-12-14).
//
// Le message a montrer pour une requete qui a echoue, le meme partout :
//   - pas de reseau (statut 0) : « Verifiez votre connexion internet » ;
//   - l'API (ou nginx, pendant une mise a jour) a donne son message : celui-la ;
//   - sinon, le texte de l'ecran (`cleParDefaut`).
//
// Avant, chaque ecran recopiait ce choix a sa facon, et une vingtaine
// d'ecrans n'en faisaient rien : la liste restait vide, comme s'il n'y avait
// aucune donnee.
import type { I18nService } from '../services/i18n.service';

/** Le texte par defaut d'un chargement qui n'a pas abouti. */
export const CLE_ERREUR_CHARGEMENT = 'COMMON.ERR_CHARGEMENT';

export function messageDErreur(erreur: unknown, i18n: Pick<I18nService, 't'>, cleParDefaut = CLE_ERREUR_CHARGEMENT): string {
  const e = erreur as { status?: number; error?: { error?: unknown } | null } | null;
  if (e?.status === 0) return i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE');
  const message = e?.error?.error;
  if (typeof message === 'string' && message.trim()) return message;
  return i18n.t(cleParDefaut);
}
