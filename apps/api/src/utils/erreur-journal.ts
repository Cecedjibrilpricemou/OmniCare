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

/** La cause d'un message d'erreur, sans la requete qu'il recopie (S3, 2026-12-07). */
export function causeSeule(message: string): string {
  return cause(message);
}

/**
 * Une pile d'appels sans donnees : la cause, puis les seules lignes « at ... ».
 * L'en-tete d'une pile recopie le message entier, requete Prisma comprise.
 */
export function pileSansDonnees(pile: string): string {
  const lignes = pile.split('\n');
  const estUnCadre = (l: string) => /^\s*at\s/.test(l);
  const entete = lignes.filter((l) => !estUnCadre(l)).join('\n');
  return [cause(entete), ...lignes.filter(estUnCadre).slice(0, 20).map((l) => l.trim())].join('\n');
}

/** Assez pour reconnaitre l'adresse, pas pour la recopier. */
export function masquerAdresse(email: string): string {
  const [local, domaine] = email.split('@');
  return local && domaine ? `${local[0]}•••@${domaine}` : '•••';
}

/** Les deux derniers chiffres, rien de plus. */
export function masquerNumero(telephone: string): string {
  const t = telephone.trim();
  return t.length <= 2 ? '••' : `•••${t.slice(-2)}`;
}

const CLES_ERREUR = new Set(['erreur', 'error', 'err', 'reason', 'raison', 'cause']);
const CLES_ADRESSE = new Set(['email', 'destinataire']);
const CLES_NUMERO = new Set(['telephone']);

/**
 * S3 (2026-12-07) : rien de personnel ni de medical dans le journal, quel que
 * soit l'appel. Un message d'erreur passe en texte (`erreur: e.message`) est
 * ramene a sa cause ; une pile, a la cause et a ses cadres ; une adresse ou un
 * numero, a de quoi le reconnaitre. Un message sur plusieurs lignes est celui
 * d'une erreur : sa cause suffit.
 */
export function sansDonneesPersonnelles<T extends Record<string, unknown>>(info: T): T {
  const r = info as Record<string, unknown>;
  for (const cle of Object.keys(r)) {
    const v = r[cle];
    if (typeof v !== 'string') continue;
    if (CLES_ERREUR.has(cle)) r[cle] = cause(v);
    else if (cle === 'stack') r[cle] = pileSansDonnees(v);
    else if (CLES_ADRESSE.has(cle)) r[cle] = masquerAdresse(v);
    else if (CLES_NUMERO.has(cle)) r[cle] = masquerNumero(v);
  }
  if (typeof r['message'] === 'string' && r['message'].includes('\n')) r['message'] = cause(r['message']);
  return info;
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
