// Les frontieres entre les trois espaces de la V2 (docs/V2-TROIS-ESPACES.md).
//
// Chaque espace - front-office, espace professionnel, back-office - a sa
// propre application, construite a partir de sa table de routes
// (src/espaces/<espace>/) : un ecran n'entre dans une application que si sa
// table de routes y mene. **Un import direct passe outre** : si l'ecran d'un
// patient importait un fichier de l'administration, ce fichier partirait dans
// le navigateur du patient.
//
// Ce fichier tient donc trois regles, sur tout le code hors tests :
//   - le code commun (core/, shared/...) n'importe aucun ecran ;
//   - un ecran n'importe pas un ecran d'un autre espace. Ce qui sert a
//     plusieurs espaces va dans le code commun ;
//   - le point d'entree d'un espace ne mene qu'aux ecrans de son espace, et
//     jamais a la table de routes de la V1, qui mene a tout.
//
// Seule la V1 (app.routes.ts, et app.config.ts qui l'importe) mene a tout :
// elle reste en ligne jusqu'a la bascule.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, normalize, relative, sep } from 'node:path';

type Espace = 'front' | 'pro' | 'admin' | 'commun';

/** L'espace de chaque dossier de features/. Un dossier nouveau doit y etre range. */
export const ESPACE_DES_ECRANS: Record<string, Espace> = {
  landing: 'front',
  public: 'front',
  patient: 'front',
  asc: 'pro',
  medecin: 'pro',
  infirmier: 'pro',
  hopital: 'pro',
  laboratoire: 'pro',
  pharmacien: 'pro',
  'admin-structure': 'pro',
  assureur: 'pro',
  livreur: 'pro',
  admin: 'admin',
  // La connexion existe dans chaque espace.
  auth: 'commun',
  // Les ecrans de plus d'un espace : la relecture des acces d'urgence sert
  // l'administration de la plateforme et le directeur d'etablissement.
  commun: 'commun',
};

const SRC = join(process.cwd(), 'src');
const APP = join(SRC, 'app');
const ESPACES = join(SRC, 'espaces');

/** Les fichiers de la V1, qui menent a tout jusqu'a la bascule. */
const V1 = new Set(['app/app.routes.ts', 'app/app.config.ts']);

const IMPORT = /(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin);
    return nom.endsWith('.ts') && !nom.endsWith('.spec.ts') ? [chemin] : [];
  });
}

const versSrc = (chemin: string) => relative(SRC, chemin).split(sep).join('/');

/** Le dossier d'ecrans d'un chemin (`app/features/<dossier>/...`), ou null. */
function dossierEcran(chemin: string): string | null {
  const m = /^app\/features\/([^/]+)\//.exec(versSrc(chemin));
  return m ? m[1]! : null;
}

/** L'espace d'un point d'entree (`espaces/<espace>/...`), ou null. */
function espaceDuPointDEntree(chemin: string): string | null {
  const m = /^espaces\/([^/]+)\//.exec(versSrc(chemin));
  return m ? m[1]! : null;
}

interface Import { depuis: string; vers: string; cible: string; dossierDepuis: string | null; dossierVers: string | null; entree: string | null }

function tousLesImports(): Import[] {
  const sources = [...fichiers(APP), ...fichiers(ESPACES)];
  return sources.flatMap((f) => {
    const texte = readFileSync(f, 'utf8');
    const trouves: Import[] = [];
    for (const m of texte.matchAll(IMPORT)) {
      const vers = m[1] ?? m[2]!;
      if (!vers.startsWith('.')) continue;
      const absolu = normalize(join(dirname(f), vers));
      trouves.push({
        depuis: versSrc(f), vers, cible: versSrc(absolu),
        dossierDepuis: dossierEcran(f), dossierVers: dossierEcran(absolu), entree: espaceDuPointDEntree(f),
      });
    }
    return trouves;
  });
}

describe('les frontieres entre les espaces', () => {
  const imports = tousLesImports();
  const versUnEcran = imports.filter((i) => i.dossierVers !== null);

  it('chaque dossier d ecrans est range dans un espace', () => {
    const dossiers = readdirSync(join(APP, 'features')).filter((d) => statSync(join(APP, 'features', d)).isDirectory());
    expect(dossiers.filter((d) => !(d in ESPACE_DES_ECRANS))).toEqual([]);
  });

  it("le code commun n'importe aucun ecran", () => {
    const fautifs = versUnEcran
      .filter((i) => i.dossierDepuis === null && i.entree === null && !V1.has(i.depuis))
      .map((i) => `${i.depuis} -> ${i.vers}`);
    expect(fautifs).toEqual([]);
  });

  it("un ecran n'importe pas un ecran d'un autre espace", () => {
    const fautifs = versUnEcran
      .filter((i) => i.dossierDepuis !== null && i.dossierDepuis !== i.dossierVers)
      .filter((i) => {
        const de = ESPACE_DES_ECRANS[i.dossierDepuis!];
        const vers = ESPACE_DES_ECRANS[i.dossierVers!];
        return vers !== 'commun' && de !== vers;
      })
      .map((i) => `${i.depuis} -> ${i.vers}`);
    expect(fautifs).toEqual([]);
  });

  it("le point d'entree d'un espace ne mene qu'a ses ecrans, jamais a la V1", () => {
    const fautifs = imports
      .filter((i) => i.entree !== null)
      .filter((i) => {
        if (V1.has(i.cible.replace(/\.ts$/, '') + '.ts')) return true;
        if (i.dossierVers === null) return false;
        const vers = ESPACE_DES_ECRANS[i.dossierVers];
        return vers !== 'commun' && vers !== i.entree;
      })
      .map((i) => `${i.depuis} -> ${i.vers}`);
    expect(fautifs).toEqual([]);
  });

  it('la regle voit bien les imports : la V1 mene aux trois espaces, chaque espace a ses ecrans', () => {
    // Sans cette verification, une expression mal ecrite ne trouverait aucun
    // import et les regles passeraient toujours.
    const espacesDe = (filtre: (i: Import) => boolean) =>
      [...new Set(versUnEcran.filter(filtre).map((i) => ESPACE_DES_ECRANS[i.dossierVers!]))].sort();
    expect(espacesDe((i) => i.depuis === 'app/app.routes.ts')).toEqual(['admin', 'commun', 'front', 'pro']);
    expect(espacesDe((i) => i.entree === 'admin')).toEqual(['admin', 'commun']);
    expect(espacesDe((i) => i.entree === 'pro')).toEqual(['commun', 'pro']);
    expect(espacesDe((i) => i.entree === 'front')).toEqual(['commun', 'front']);
  });
});
