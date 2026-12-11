// shared/components/test-appareil — lot T1 (2026-12-11) : les regles du test,
// a part du composant pour etre testees sans camera ni reseau.
import type { ResultatTestAppareil } from '@baobaoheath/shared-types';

/** Un point du test : pas encore lance, en cours, bon ou mauvais. */
export type EtatPoint = 'attente' | 'en_cours' | 'ok' | 'ko';

/** Au-dela de 3 secondes pour 256 Ko, la video ne passera pas bien. */
export const DELAI_DEBIT_MAX_MS = 3000;
/** Le temps laisse au patient pour dire quelques mots. */
export const DUREE_ECOUTE_MS = 6000;
/** Le temps laisse au relais pour repondre. */
export const DELAI_RELAIS_MS = 5000;
/** Le niveau (0 a 1) au-dessus duquel on a entendu une voix. */
export const SEUIL_VOIX = 0.04;

/**
 * Le resultat du test : le premier point en echec, dans l'ordre ou il gene
 * la consultation (sans image, le medecin ne voit rien ; sans son, il
 * n'entend rien ; une connexion faible gene les deux).
 */
export function resultatDuTest(points: { camera: EtatPoint; micro: EtatPoint; connexion: EtatPoint }): ResultatTestAppareil {
  if (points.camera === 'ko') return 'CAMERA_KO';
  if (points.micro === 'ko') return 'MICRO_KO';
  if (points.connexion === 'ko') return 'CONNEXION_FAIBLE';
  return 'OK';
}

/** La connexion est-elle trop lente pour la video ? */
export function debitFaible(dureeMs: number): boolean {
  return !Number.isFinite(dureeMs) || dureeMs > DELAI_DEBIT_MAX_MS;
}

/**
 * Le niveau sonore, de 0 a 1, d'un echantillon (valeurs 0 a 255 centrees
 * sur 128, comme les rend `getByteTimeDomainData`).
 */
export function niveauSonore(echantillon: ArrayLike<number>): number {
  if (!echantillon.length) return 0;
  let somme = 0;
  for (let i = 0; i < echantillon.length; i++) {
    const v = (echantillon[i] - 128) / 128;
    somme += v * v;
  }
  return Math.min(1, Math.sqrt(somme / echantillon.length));
}

/** Le relais doit-il etre essaye ? Seulement s'il y en a un de configure. */
export function aUnRelais(iceServers: RTCIceServer[]): boolean {
  return iceServers.some((s) => {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    return urls.some((u) => /^turns?:/.test(u));
  });
}
