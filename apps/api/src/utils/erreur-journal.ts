// Une erreur lisible dans le journal (2026-11-24).
//
// Le constat : dans les journaux de Dokploy, deux taches planifiees ont echoue
// pendant un redeploiement avec pour seul detail `{"clientVersion":"7.10.1"}`.
// Une erreur passee en metadonnee (`logger.error('...', { error })`) etait
// ecrite en JSON, et `JSON.stringify` ne garde d'un objet `Error` que ses
// proprietes enumerables : ni le message, ni le nom, ni le code. Rien ne disait
// si la base etait injoignable, ou si une colonne manquait.
//
// On garde ce qui explique, et rien de ce qui pourrait porter une donnee de
// sante : le nom, les codes (Prisma `P2002`, `P1001`, Node `ECONNREFUSED`), les
// champs en cause d'une contrainte, et le message ramene a sa derniere ligne.
// Un message d'erreur Prisma reproduit la requete et ses valeurs au milieu ;
// sa derniere ligne est la cause (« The column `stocks.idRayon` does not
// exist », « Can't reach database server at `postgres:5432` »).

const LONGUEUR_MAX = 300;

export interface ErreurLisible {
  nom: string;
  message: string;
  code?: string;
  champs?: string[];
}

/** La cause, sans la requete : la derniere ligne non vide, bornee. */
function cause(message: string): string {
  const lignes = message.split('\n').map((l) => l.trim()).filter(Boolean);
  const derniere = lignes.at(-1) ?? '';
  return derniere.length > LONGUEUR_MAX ? `${derniere.slice(0, LONGUEUR_MAX)}…` : derniere;
}

export function erreurLisible(e: unknown): ErreurLisible | unknown {
  if (!(e instanceof Error)) return e;
  const brut = e as Error & { code?: unknown; errorCode?: unknown; meta?: { target?: unknown } };
  const code = [brut.code, brut.errorCode].find((c): c is string => typeof c === 'string');
  const cible = brut.meta?.target;
  const champs = Array.isArray(cible) ? cible.map(String) : typeof cible === 'string' ? [cible] : undefined;
  return {
    nom: e.name,
    message: cause(e.message),
    ...(code ? { code } : {}),
    ...(champs ? { champs } : {}),
  };
}

/**
 * Remplace, dans les metadonnees d'une ligne de journal, chaque erreur par sa
 * forme lisible. Un seul niveau : c'est ainsi que le code les passe
 * (`{ error }`, `{ err }`).
 */
export function erreursLisibles<T extends Record<string, unknown>>(info: T): T {
  for (const cle of Object.keys(info)) {
    if (info[cle] instanceof Error) (info as Record<string, unknown>)[cle] = erreurLisible(info[cle]);
  }
  return info;
}
