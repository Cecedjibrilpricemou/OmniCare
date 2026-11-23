// Les migrations ne suppriment jamais les index ecrits a la main.
//
// Deux index sont en SQL brut, parce que Prisma ne sait pas les declarer, et
// chaque migration generee propose de les supprimer (PASSATION.md, section 5) :
//   - medicaments_recherche_trgm : sans lui, la recherche de medicaments
//     tombe en production ;
//   - commandes_origine_par_ordonnance : sans lui, deux lancements simultanes
//     font deux commandes completes pour la meme ordonnance.
// Le 2026-11-22, un DROP INDEX laisse au milieu d'une migration a supprime le
// premier sur une base locale. Ce test refuse toute migration qui le fait.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS = join(__dirname, '..', 'prisma', 'migrations');
const PROTEGES = ['medicaments_recherche_trgm', 'commandes_origine_par_ordonnance'];

const migrations = readdirSync(MIGRATIONS)
  .filter((d) => statSync(join(MIGRATIONS, d)).isDirectory())
  .map((d) => ({ nom: d, sql: readFileSync(join(MIGRATIONS, d, 'migration.sql'), 'utf8') }));

/** Les suppressions d'un index protege, hors commentaires. */
function suppressions(sql: string): string[] {
  return sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('--'))
    .filter((l) => /DROP\s+INDEX/i.test(l) && PROTEGES.some((p) => l.includes(p)));
}

describe('les migrations', () => {
  it('le parcours trouve bien les migrations', () => {
    expect(migrations.length).toBeGreaterThan(90);
  });

  it('aucune ne supprime un index ecrit a la main', () => {
    const fautives = migrations.flatMap((m) => suppressions(m.sql).map((l) => `${m.nom} : ${l.trim()}`));
    expect(fautives).toEqual([]);
  });

  it('la regle voit bien une suppression', () => {
    expect(suppressions('-- DROP INDEX "medicaments_recherche_trgm";\nCREATE TABLE x();')).toEqual([]);
    expect(suppressions('CREATE TABLE x();\nDROP INDEX "medicaments_recherche_trgm";')).toHaveLength(1);
    expect(suppressions('drop index if exists "commandes_origine_par_ordonnance";')).toHaveLength(1);
  });
});
