// Outil commun aux tests S2b : toutes les routes montées, avec ce qui les garde.
//
// Il lit la pile réelle de chaque routeur, comme `routes-exhaustivite.test.ts`,
// avec deux différences :
// - **les rôles effectifs** sont l'intersection de toutes les gardes de rôle
//   rencontrées (celle du routeur puis celle de la route), car une demande
//   doit les franchir toutes ;
// - **le code des gestionnaires** est gardé, pour vérifier qu'une route lit
//   bien l'appelant avant de servir quoi que ce soit.
//
// Les tests qui l'utilisent doivent simuler Prisma et Redis avant de l'appeler.
import { readdirSync } from 'fs';
import { join } from 'path';

type Poignee = { name?: string; roles?: readonly string[]; toString(): string };
type Couche = {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: Poignee }[] };
  handle?: Poignee;
};

export interface RouteInventoriee {
  /** `fichier MÉTHODE chemin`, le chemin tel que déclaré dans son routeur. */
  clef: string;
  fichier: string;
  methode: string;
  chemin: string;
  connectee: boolean;
  /** `null` : aucune garde de rôle, tout compte connecté passe. */
  roles: string[] | null;
  /** Le code du gestionnaire final de la route : celui qui sert la réponse. */
  code: string;
  /** S4 : le code de chaque intermediaire avant lui (validateurs, televersement...). */
  intermediaires: string[];
}

export const ADMINISTRATION_PLATEFORME = ['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN'];

function intersection(roles: string[] | null, garde: readonly string[]): string[] {
  return roles === null ? [...garde] : roles.filter((r) => garde.includes(r));
}

export function fichiersDeRoutes(): string[] {
  return readdirSync(join(__dirname, '..', '..', 'src', 'routes'))
    .filter((f) => f.endsWith('.routes.ts'))
    .map((f) => f.replace('.routes.ts', ''))
    .sort();
}

export function inventaireDesRoutes(): RouteInventoriee[] {
  const routes: RouteInventoriee[] = [];
  for (const fichier of fichiersDeRoutes()) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const routeur = require(`../../src/routes/${fichier}.routes`).default as { stack: Couche[] };
    let connecteGlobal = false;
    let rolesGlobaux: string[] | null = null;
    for (const couche of routeur.stack) {
      if (!couche.route) {
        if (couche.handle?.name === 'authenticate') connecteGlobal = true;
        if (couche.handle?.roles) rolesGlobaux = intersection(rolesGlobaux, couche.handle.roles);
        continue;
      }
      let connectee = connecteGlobal;
      let roles = rolesGlobaux === null ? null : [...rolesGlobaux];
      const gestionnaires: string[] = [];
      for (const c of couche.route.stack) {
        if (c.handle?.name === 'authenticate') connectee = true;
        else if (c.handle?.roles) roles = intersection(roles, c.handle.roles);
        else if (c.handle) gestionnaires.push(c.handle.toString());
      }
      const code = gestionnaires.at(-1) ?? '';
      const intermediaires = gestionnaires.slice(0, -1);
      for (const methode of Object.keys(couche.route.methods)) {
        if (!couche.route.methods[methode]) continue;
        const m = methode.toUpperCase();
        routes.push({
          clef: `${fichier} ${m} ${couche.route.path}`,
          fichier, methode: m, chemin: couche.route.path, connectee, roles, code, intermediaires,
        });
      }
    }
  }
  return routes;
}

/** Ce rôle franchit-il les gardes de la route ? (`null` = tout compte connecté.) */
export function ouverteA(route: RouteInventoriee, role: string): boolean {
  return route.connectee && (route.roles === null || route.roles.includes(role));
}
