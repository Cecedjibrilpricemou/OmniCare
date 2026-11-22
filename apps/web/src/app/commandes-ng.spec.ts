// Chaque commande Angular nomme son projet.
//
// Depuis la V2, l'espace de travail compte plusieurs applications (la V1 et
// le back-office, puis l'espace professionnel et le front-office). Une
// commande `ng build`, `ng serve` ou `ng test` sans nom de projet echoue alors
// (« Cannot determine project for command ») : c'est arrive en CI le
// 2026-11-22, et le Dockerfile de production, qui passe par `npm run build`,
// aurait casse au deploiement de la meme facon.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const WEB = process.cwd();
const PROJETS = Object.keys(JSON.parse(readFileSync(join(WEB, 'angular.json'), 'utf8')).projects as Record<string, unknown>);
const COMMANDE_NG = /\bng (build|serve|test)\b([^"`\n]*)/g;

/** Les commandes `ng` de ce texte qui ne nomment aucun projet de l'espace de travail. */
function sansProjet(texte: string): string[] {
  return [...texte.matchAll(COMMANDE_NG)]
    .filter((m) => {
      const premier = m[2]!.trim().split(/\s+/)[0] ?? '';
      return !PROJETS.includes(premier);
    })
    .map((m) => m[0].trim());
}

describe('les commandes Angular', () => {
  it("l'espace de travail compte bien plusieurs projets", () => {
    expect(PROJETS).toContain('baobaoheath-web');
    expect(PROJETS).toContain('omnicare-admin');
    expect(PROJETS).toContain('omnicare-front');
    expect(PROJETS).toContain('omnicare-pro');
  });

  it.each(['package.json', 'playwright.config.ts', 'playwright.acceptance.config.ts'])(
    '%s nomme le projet de chaque commande',
    (fichier) => {
      expect(sansProjet(readFileSync(join(WEB, fichier), 'utf8'))).toEqual([]);
    },
  );

  it('la verification voit une commande sans projet', () => {
    expect(sansProjet('"build": "ng build --configuration production"')).toEqual(['ng build --configuration production']);
    expect(sansProjet('"build": "ng build omnicare-admin"')).toEqual([]);
  });
});
