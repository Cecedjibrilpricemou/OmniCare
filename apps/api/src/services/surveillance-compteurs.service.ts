// services/surveillance-compteurs.service.ts — les compteurs de la
// surveillance (S7a, 2026-12-13).
//
// Minute par minute, combien de refus d'acces (403), d'erreurs du serveur
// (5xx) et d'exports par compte. Les alertes les comparent a leurs seuils
// toutes les 5 minutes (alertes-surveillance.service.ts).
//
// **Dans Redis quand il est la** : plusieurs copies de l'API partagent alors
// les memes comptes. Sinon, en memoire (developpement, tests, Redis en
// panne). Chaque minute s'efface seule apres deux heures. Rien de personnel
// n'est garde : un nombre, et pour les exports l'identifiant interne du
// compte, le temps de compter.
import { getRedis } from '../config/redis';
import { logger } from '../config/logger';

export type Compteur = 'REFUS' | 'ERREUR';

const PREFIXE = 'baobaohealth:surveillance';
const DUREE_S = 2 * 60 * 60;
const MINUTE_MS = 60_000;

const minuteDe = (t: number) => Math.floor(t / MINUTE_MS);

const memoire = new Map<string, number>();
const memoireExports = new Map<number, Map<string, number>>();

function redisPret() {
  const r = getRedis();
  return r && r.status === 'ready' ? r : undefined;
}

/** Les minutes de plus de deux heures, oubliees. */
function purgerMemoire(minute: number): void {
  const limite = minute - DUREE_S / 60;
  for (const cle of memoire.keys()) {
    if (Number(cle.slice(cle.lastIndexOf(':') + 1)) < limite) memoire.delete(cle);
  }
  for (const m of memoireExports.keys()) if (m < limite) memoireExports.delete(m);
}

/** Un refus ou une erreur de plus. Ne bloque jamais la reponse. */
export function compter(type: Compteur, maintenant = Date.now()): void {
  const minute = minuteDe(maintenant);
  const cle = `${PREFIXE}:${type}:${minute}`;
  const r = redisPret();
  if (r) {
    r.multi().incr(cle).expire(cle, DUREE_S).exec()
      .catch((e: Error) => logger.warn('[SURVEILLANCE] compteur', { erreur: e.message }));
    return;
  }
  memoire.set(cle, (memoire.get(cle) ?? 0) + 1);
  purgerMemoire(minute);
}

/** Un export de plus pour ce compte. */
export function compterExport(idUtilisateur: string, maintenant = Date.now()): void {
  const minute = minuteDe(maintenant);
  const r = redisPret();
  if (r) {
    const cle = `${PREFIXE}:EXPORT:${minute}`;
    r.multi().hincrby(cle, idUtilisateur, 1).expire(cle, DUREE_S).exec()
      .catch((e: Error) => logger.warn('[SURVEILLANCE] compteur des exports', { erreur: e.message }));
    return;
  }
  const parCompte = memoireExports.get(minute) ?? new Map<string, number>();
  parCompte.set(idUtilisateur, (parCompte.get(idUtilisateur) ?? 0) + 1);
  memoireExports.set(minute, parCompte);
  purgerMemoire(minute);
}

const minutesDe = (minutes: number, maintenant: number) => {
  const fin = minuteDe(maintenant);
  return Array.from({ length: minutes }, (_, i) => fin - i);
};

/** Le total des `minutes` dernieres minutes, la minute en cours comprise. */
export async function totalDepuis(type: Compteur, minutes: number, maintenant = Date.now()): Promise<number> {
  const cles = minutesDe(minutes, maintenant).map((m) => `${PREFIXE}:${type}:${m}`);
  let total = cles.reduce((t, c) => t + (memoire.get(c) ?? 0), 0);
  const r = redisPret();
  if (r) {
    const valeurs = await r.mget(...cles);
    total += valeurs.reduce((t, v) => t + (Number(v) || 0), 0);
  }
  return total;
}

/** Les exports de chaque compte sur les `minutes` dernieres minutes. */
export async function exportsParCompte(minutes: number, maintenant = Date.now()): Promise<Map<string, number>> {
  const total = new Map<string, number>();
  const ajouter = (id: string, n: number) => total.set(id, (total.get(id) ?? 0) + n);
  const liste = minutesDe(minutes, maintenant);
  for (const m of liste) memoireExports.get(m)?.forEach((n, id) => ajouter(id, n));
  const r = redisPret();
  if (r) {
    const p = r.pipeline();
    for (const m of liste) p.hgetall(`${PREFIXE}:EXPORT:${m}`);
    for (const [erreur, valeur] of (await p.exec()) ?? []) {
      if (erreur || !valeur) continue;
      for (const [id, n] of Object.entries(valeur as Record<string, string>)) ajouter(id, Number(n) || 0);
    }
  }
  return total;
}

/** Pour les tests : repartir de zero. */
export function viderCompteursMemoire(): void {
  memoire.clear();
  memoireExports.clear();
}
