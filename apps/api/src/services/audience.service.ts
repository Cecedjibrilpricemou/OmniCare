// Les visites de la plateforme (decision du 2026-12-07).
//
// Sans cookie et sans outil exterieur : les donnees des visiteurs d'une
// plateforme de sante ne partent chez personne. Le serveur ne garde que des
// nombres par jour, dans Redis :
//
// - pages vues : un compteur par jour ;
// - visiteurs sans compte : un HyperLogLog par jour. On y verse un code tire de
//   l'adresse et du navigateur, mele a un sel tire au hasard chaque jour. Le
//   sel disparait le surlendemain ; l'adresse n'est jamais ecrite. Un
//   HyperLogLog ne garde pas ce qu'on y verse, seulement de quoi estimer
//   combien de valeurs differentes il a vues ;
// - comptes : un HyperLogLog par jour, nourri par le controle de connexion.
//
// Les cles vivent 35 jours : de quoi compter 30 jours glissants, rien de plus.
// Plusieurs personnes derriere la meme adresse et le meme navigateur comptent
// pour une : le nombre de visiteurs est une estimation basse.
import { createHash, randomBytes } from 'crypto';
import type { AudienceView, PeriodesAudienceView } from '@baobaoheath/shared-types';
import { getRedis } from '../config/redis';
import { logger } from '../config/logger';

const VIE_DES_CLES = 35 * 24 * 3600;
const VIE_DU_SEL = 2 * 24 * 3600;
const CLE_DEPUIS = 'audience:depuis';

/** Robots, apercus de liens, scripts : ce ne sont pas des visiteurs. */
const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|curl|wget|python|httpclient|headless|lighthouse/i;

/** Le jour UTC (l'heure de Conakry), AAAA-MM-JJ. */
export function jourUTC(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Les n derniers jours, aujourd'hui compris. */
export function derniersJours(maintenant: Date, n: number): string[] {
  return Array.from({ length: n }, (_, i) => jourUTC(new Date(maintenant.getTime() - i * 86_400_000)));
}

const cle = (genre: 'pages' | 'visiteurs' | 'comptes', jour: string) => `audience:${genre}:${jour}`;

export function estUnRobot(userAgent: string | undefined): boolean {
  return !userAgent || ROBOT.test(userAgent);
}

async function selDuJour(jour: string): Promise<string | null> {
  const redis = getRedis();
  if (!redis) return null;
  const k = `audience:sel:${jour}`;
  await redis.set(k, randomBytes(32).toString('hex'), 'EX', VIE_DU_SEL, 'NX');
  return redis.get(k);
}

/** Une page vue. `connecte` : la personne a une session ; elle compte deja parmi les comptes. */
export async function noterVisite(v: { ip: string | undefined; userAgent: string | undefined; connecte: boolean }, maintenant = new Date()): Promise<void> {
  const redis = getRedis();
  if (!redis || estUnRobot(v.userAgent)) return;
  try {
    const jour = jourUTC(maintenant);
    const ops = redis.multi()
      .incr(cle('pages', jour)).expire(cle('pages', jour), VIE_DES_CLES)
      .setnx(CLE_DEPUIS, jour);
    if (!v.connecte) {
      const sel = await selDuJour(jour);
      if (sel) {
        const code = createHash('sha256').update(`${sel}|${v.ip ?? ''}|${v.userAgent ?? ''}`).digest('hex');
        ops.pfadd(cle('visiteurs', jour), code).expire(cle('visiteurs', jour), VIE_DES_CLES);
      }
    }
    await ops.exec();
  } catch (e) {
    logger.warn('Compteur de visites indisponible', { error: (e as Error).message });
  }
}

// Un compte n'est verse qu'une fois par jour et par processus : le controle de
// connexion passe a chaque requete, Redis n'a pas a le voir a chaque fois.
let jourEnMemoire = '';
const dejaComptes = new Set<string>();

/** Appele par le controle de connexion ; ne ralentit ni ne fait jamais echouer la requete. */
export function noterCompteActif(idUtilisateur: string, maintenant = new Date()): void {
  const redis = getRedis();
  if (!redis) return;
  const jour = jourUTC(maintenant);
  if (jour !== jourEnMemoire) { jourEnMemoire = jour; dejaComptes.clear(); }
  if (dejaComptes.has(idUtilisateur)) return;
  dejaComptes.add(idUtilisateur);
  redis.multi()
    .pfadd(cle('comptes', jour), idUtilisateur).expire(cle('comptes', jour), VIE_DES_CLES)
    .setnx(CLE_DEPUIS, jour)
    .exec()
    .catch((e: Error) => {
      dejaComptes.delete(idUtilisateur);
      logger.warn('Compteur de comptes indisponible', { error: e.message });
    });
}

/** Pour les tests : oublier les comptes deja verses. */
export function oublierComptesEnMemoire(): void {
  jourEnMemoire = '';
  dejaComptes.clear();
}

const ZERO: PeriodesAudienceView = { aujourdHui: 0, septJours: 0, trenteJours: 0 };

export async function getAudience(maintenant = new Date()): Promise<AudienceView> {
  const redis = getRedis();
  const vide: AudienceView = { disponible: false, depuis: null, visiteurs: ZERO, pagesVues: ZERO, comptes: ZERO };
  if (!redis) return vide;
  try {
    const jours = derniersJours(maintenant, 30);
    const periodes = [jours.slice(0, 1), jours.slice(0, 7), jours];
    const unions = (genre: 'visiteurs' | 'comptes') => Promise.all(periodes.map((p) => redis.pfcount(...p.map((j) => cle(genre, j)))));
    const [visiteurs, comptes, pages, depuis] = await Promise.all([
      unions('visiteurs'),
      unions('comptes'),
      redis.mget(...jours.map((j) => cle('pages', j))),
      redis.get(CLE_DEPUIS),
    ]);
    const parJour = pages.map((p) => Number(p ?? 0));
    const somme = (n: number) => parJour.slice(0, n).reduce((a, b) => a + b, 0);
    const en = ([a, s, t]: number[]): PeriodesAudienceView => ({ aujourdHui: a, septJours: s, trenteJours: t });
    return {
      disponible: true,
      depuis,
      visiteurs: en(visiteurs),
      pagesVues: en([somme(1), somme(7), somme(30)]),
      comptes: en(comptes),
    };
  } catch (e) {
    logger.warn('Lecture du compteur de visites impossible', { error: (e as Error).message });
    return vide;
  }
}
