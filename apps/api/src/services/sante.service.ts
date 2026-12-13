// S7b (2026-12-13) : l'etat des dependances de l'API, lu par la sante
// interne (`/health`, pour Docker) et par la sante publique
// (`/api/v1/sante`, pour la surveillance de disponibilite).
import { prisma } from '../config/prisma';
import { getRedis } from '../config/redis';

export type EtatDependance = 'ok' | 'error';

/**
 * Une dependance qui ne repond pas en quelques secondes est en panne, pour la
 * surveillance comme pour la personne qui attend. Sans cette borne, une base
 * figee faisait attendre la sonde jusqu'a son propre delai, et l'alerte
 * partait plus tard.
 */
export const DELAI_VERIFICATION_MS = 3000;

function avecDelai<T>(promesse: Promise<T>, ms: number): Promise<T> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<never>((_, rejeter) => {
    minuteur = setTimeout(() => rejeter(new Error('delai depasse')), ms);
  });
  return Promise.race([promesse, delai]).finally(() => clearTimeout(minuteur));
}

/** PostgreSQL toujours ; Redis quand il est configure. */
export async function verifierDependances(
  delaiMs = DELAI_VERIFICATION_MS,
): Promise<Record<string, EtatDependance>> {
  const etats: Record<string, EtatDependance> = {};

  try {
    await avecDelai(prisma.$queryRaw`SELECT 1`, delaiMs);
    etats['postgres'] = 'ok';
  } catch {
    etats['postgres'] = 'error';
  }

  const redis = getRedis();
  if (redis) {
    try {
      await avecDelai(redis.ping(), delaiMs);
      etats['redis'] = 'ok';
    } catch {
      etats['redis'] = 'error';
    }
  }

  return etats;
}

export function toutVaBien(etats: Record<string, EtatDependance>): boolean {
  return Object.values(etats).every((e) => e === 'ok');
}
