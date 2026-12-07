// S3 (2026-12-07) : le semis des tests de parcours (seed-e2e.ts) cree des
// comptes dont le mot de passe est ecrit dans le depot, donc public. Il ne
// tourne que sur une base jetable : sur cette machine, jamais en production.
//
// Separe du script pour etre testable : l'importer lancerait le semis.

const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Pourquoi ce semis est refuse ici ; null s'il peut tourner. */
export function refusDuSemisDeTest(env: Record<string, string | undefined>): string | null {
  if (env['NODE_ENV'] === 'production') return 'NODE_ENV=production';
  const url = env['DATABASE_URL'] ?? '';
  let hote: string;
  try {
    hote = new URL(url).hostname;
  } catch {
    return 'DATABASE_URL illisible';
  }
  return HOTES_LOCAUX.has(hote) ? null : `la base n'est pas sur cette machine (${hote})`;
}
