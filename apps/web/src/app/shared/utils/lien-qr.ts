// shared/utils/lien-qr.ts — ce que contient un QR code (2026-12-04).
//
// Un QR porte un lien `<origine>/q/<type>/<code>` : n'importe quel telephone
// ouvre alors une page qui dit si le code est authentique. Les lecteurs de
// l'application acceptent ce lien comme l'ancien code brut : les cartes deja
// imprimees restent valables.
import type { TypeQrPublic } from '@baobaoheath/shared-types';

/**
 * `origine` : le site ou la page s'ouvre. Le QR d'une structure s'affiche
 * dans l'espace professionnel mais mene au site public (messagerie, lot 3).
 */
export function lienQr(type: TypeQrPublic, code: string, origine = window.location.origin): string {
  return `${origine}/q/${type}/${encodeURIComponent(code)}`;
}

/** Le code porte par un QR : le dernier morceau d'un lien `/q/...`, ou le texte tel quel. */
export function codeDepuisQr(texte: string): string {
  const t = texte.trim();
  const m = /^https?:\/\/[^/]+\/q\/(?:patient|carte|livreur)\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(t);
  if (!m) return t;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}
