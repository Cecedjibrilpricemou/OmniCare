// Le texte de la consultation en ligne existe a deux endroits : le script de
// preparation (prisma/seed-textes-consentement.ts) et la migration qui le
// publie en production (l'image n'a pas tsx). Ils doivent rester identiques,
// caractere pour caractere : sinon, le script publierait une version de plus
// et tous les patients verraient « le texte a change ».
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const prisma = join(__dirname, '..', 'prisma');
const seed = readFileSync(join(prisma, 'seed-textes-consentement.ts'), 'utf8').replace(/\r\n/g, '\n');
const dossier = readdirSync(join(prisma, 'migrations')).find((d) => d.endsWith('_texte_consentement_teleconsultation'));
const sql = readFileSync(join(prisma, 'migrations', dossier!, 'migration.sql'), 'utf8').replace(/\r\n/g, '\n');

/** Les textes TELECONSULTATION du script, tels que `corps.join('\n')` les donne. */
function textesDuScript(): { langue: string; titre: string; corps: string }[] {
  const blocs = seed.split('scope: ConsentScope.TELECONSULTATION,').slice(1);
  return blocs.map((b) => {
    const bloc = b.slice(0, b.indexOf("].join('\\n')"));
    const langue = /langue: '(\w\w)'/.exec(bloc)?.[1] ?? 'fr';
    const titre = /titre: '([^']*)'/.exec(bloc)![1]!;
    const lignes = [...bloc.slice(bloc.indexOf('corps: [')).matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2] ?? '');
    return { langue, titre, corps: lignes.join('\n') };
  });
}

const DOLLAR = '$';
const entre = (balise: string, texte: string) => `${DOLLAR}${balise}${DOLLAR}${texte}${DOLLAR}${balise}${DOLLAR}`;

describe('le texte de la consultation en ligne', () => {
  const textes = textesDuScript();

  it('existe en francais et en anglais, avec la phrase sur le paiement', () => {
    expect(textes.map((t) => t.langue).sort()).toEqual(['en', 'fr']);
    expect(textes.find((t) => t.langue === 'fr')!.corps).toMatch(/se paie en ligne avant la séance/);
    expect(textes.find((t) => t.langue === 'en')!.corps).toMatch(/paid online before the session/);
  });

  it.each(['fr', 'en'])('la migration publie exactement le texte du script (%s)', (langue) => {
    const t = textes.find((x) => x.langue === langue)!;
    expect(sql).toContain(entre('titre', t.titre));
    // Une fois a inserer, une fois pour ne pas publier deux fois le meme.
    expect(sql.split(entre('texte', t.corps)).length - 1).toBe(2);
  });

  it('ne touche a aucun autre texte, ne modifie ni ne supprime rien', () => {
    const code = sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
    expect(code).not.toMatch(/\b(UPDATE|DELETE|DROP|TRUNCATE|ALTER)\b/i);
    expect(code.match(/'TELECONSULTATION'::"ConsentScope"/g)).toHaveLength(2);
    expect(code).not.toMatch(/DOSSIER_MEDICAL|FHIR_EXPORT|RAPPELS_SMS|RECHERCHE_ANONYMISEE/);
  });
});
