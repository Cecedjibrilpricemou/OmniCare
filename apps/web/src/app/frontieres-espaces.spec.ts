// Les frontieres entre les trois espaces de la V2 (docs/V2-TROIS-ESPACES.md).
//
// Chaque espace - front-office, espace professionnel, back-office - aura sa
// propre application, construite a partir de sa table de routes : un ecran
// n'entre dans une application que si sa table de routes y mene. **Un import
// direct passe outre** : si l'ecran d'un patient importait un fichier de
// l'administration, ce fichier partirait dans le navigateur du patient.
//
// Ce fichier tient donc deux regles, sur tout le code hors tests :
//   - le code commun (core/, shared/...) n'importe aucun ecran ;
//   - un ecran n'importe pas un ecran d'un autre espace. Ce qui sert a
//     plusieurs espaces va dans le code commun.
//
// Seules les tables de routes de la V1 (app.routes.ts) menent a tout : la V1
// reste en ligne jusqu'a la bascule.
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
};

/** Les fichiers qui menent a tout : la V1, jusqu'a la bascule. */
const V1 = new Set(['app.routes.ts']);

const RACINE = join(process.cwd(), 'src', 'app');
const IMPORT = /(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin);
    return nom.endsWith('.ts') && !nom.endsWith('.spec.ts') ? [chemin] : [];
  });
}

/** Le dossier d'ecrans d'un chemin (`features/<dossier>/...`), ou null pour le code commun. */
function dossierEcran(chemin: string): string | null {
  const morceaux = relative(RACINE, chemin).split(sep);
  return morceaux[0] === 'features' ? morceaux[1]! : null;
}

interface Import { depuis: string; vers: string; dossierDepuis: string | null; dossierVers: string }

function importsVersDesEcrans(): Import[] {
  return fichiers(RACINE).flatMap((f) => {
    const texte = readFileSync(f, 'utf8');
    const trouves: Import[] = [];
    for (const m of texte.matchAll(IMPORT)) {
      const cible = m[1] ?? m[2]!;
      if (!cible.startsWith('.')) continue;
      const absolu = normalize(join(dirname(f), cible));
      const dossierVers = dossierEcran(absolu);
      if (!dossierVers) continue;
      trouves.push({ depuis: relative(RACINE, f).split(sep).join('/'), vers: cible, dossierDepuis: dossierEcran(f), dossierVers });
    }
    return trouves;
  });
}

describe('les frontieres entre les espaces', () => {
  const imports = importsVersDesEcrans();

  it('chaque dossier d ecrans est range dans un espace', () => {
    const dossiers = readdirSync(join(RACINE, 'features')).filter((d) => statSync(join(RACINE, 'features', d)).isDirectory());
    expect(dossiers.filter((d) => !(d in ESPACE_DES_ECRANS))).toEqual([]);
  });

  it("le code commun n'importe aucun ecran", () => {
    const fautifs = imports
      .filter((i) => i.dossierDepuis === null && !V1.has(i.depuis))
      .map((i) => `${i.depuis} -> ${i.vers}`);
    expect(fautifs).toEqual([]);
  });

  it("un ecran n'importe pas un ecran d'un autre espace", () => {
    const fautifs = imports
      .filter((i) => i.dossierDepuis !== null && i.dossierDepuis !== i.dossierVers)
      .filter((i) => {
        const de = ESPACE_DES_ECRANS[i.dossierDepuis!];
        const vers = ESPACE_DES_ECRANS[i.dossierVers];
        return vers !== 'commun' && de !== vers;
      })
      .map((i) => `${i.depuis} -> ${i.vers}`);
    expect(fautifs).toEqual([]);
  });

  it('la regle voit bien les imports : la V1 mene aux trois espaces', () => {
    // Sans cette verification, une expression mal ecrite ne trouverait aucun
    // import et les deux regles passeraient toujours.
    const espacesV1 = new Set(
      imports.filter((i) => V1.has(i.depuis)).map((i) => ESPACE_DES_ECRANS[i.dossierVers]),
    );
    expect([...espacesV1].sort()).toEqual(['admin', 'commun', 'front', 'pro']);
  });
});
