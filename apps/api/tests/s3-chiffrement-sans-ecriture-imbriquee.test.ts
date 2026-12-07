// S3 (2026-12-07) : le chiffrement des champs (withFieldEncryption) ne voit
// que l'ecriture de premier niveau. Une ligne ecrite « a l'interieur » d'une
// autre - `fichier: { create: { nom } }` - part en clair. C'est ce qui
// arrivait au nom des fichiers joints de la messagerie.
//
// Ce test refuse, dans le code de l'API, toute ecriture imbriquee vers un
// modele qui porte des champs chiffres. Il lit le nom de la relation : deux
// relations de meme nom peuvent viser des modeles differents, d'ou les
// exceptions ecrites, chacune avec le modele vraiment vise.
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

import { ENCRYPTED_FIELDS } from '../src/config/prisma-encryption.extension';

const API = join(__dirname, '..');
const schema = readFileSync(join(API, 'prisma/schema.prisma'), 'utf8');

/** Les noms de relation qui menent a un modele chiffre. */
function relationsVersDesModelesChiffres(): Set<string> {
  const chiffres = new Set(Object.keys(ENCRYPTED_FIELDS));
  const noms = new Set<string>();
  for (const m of schema.matchAll(/^\s+(\w+)\s+(\w+)(\[\])?\??\s/gm)) {
    if (chiffres.has(m[2])) noms.add(m[1]);
  }
  return noms;
}

function fichiersTs(dossier: string): string[] {
  return readdirSync(dossier).flatMap((nom) => {
    const plein = join(dossier, nom);
    if (statSync(plein).isDirectory()) return nom === 'generated' ? [] : fichiersTs(plein);
    return nom.endsWith('.ts') ? [plein] : [];
  });
}

/** Ecritures imbriquees autorisees : la relation porte le meme nom, mais vise un modele sans champ chiffre. */
const EXCEPTIONS: Record<string, string> = {
  'src/services/hopital.service.ts lignes': 'DemandeAnalyse.lignes -> LigneDemandeAnalyse, sans champ chiffre',
  'src/services/commande.service.ts reponses': 'Commande.reponses -> ReponsePharmacie, sans champ chiffre',
};

describe('aucune ecriture imbriquee vers un modele chiffre', () => {
  const relations = relationsVersDesModelesChiffres();

  it('connait les relations a surveiller', () => {
    for (const r of ['patientProfile', 'fichier', 'lignes', 'consultations', 'vaccinations', 'soinsInfirmiers']) expect(relations).toContain(r);
  });

  it('le code de l API ecrit chaque ligne chiffree a son niveau', () => {
    const re = new RegExp(`\\b(${[...relations].join('|')})\\s*:\\s*\\{\\s*(create|createMany|connectOrCreate|upsert|update|updateMany)\\b`, 'g');
    const trouvees: string[] = [];
    for (const f of fichiersTs(join(API, 'src'))) {
      const texte = readFileSync(f, 'utf8');
      for (const m of texte.matchAll(re)) trouvees.push(`${relative(API, f).replace(/\\/g, '/')} ${m[1]}`);
    }
    expect(trouvees.filter((t) => !EXCEPTIONS[t])).toEqual([]);
    // Une exception qui ne sert plus doit partir : elle masquerait la suivante.
    expect(Object.keys(EXCEPTIONS).filter((e) => !trouvees.includes(e))).toEqual([]);
  });

  it('les exceptions visent bien des modeles sans champ chiffre', () => {
    for (const modele of ['LigneDemandeAnalyse', 'ReponsePharmacie']) expect(ENCRYPTED_FIELDS[modele]).toBeUndefined();
    expect(schema).toMatch(/^\s+lignes\s+LigneDemandeAnalyse\[\]/m);
    expect(schema).toMatch(/^\s+reponses\s+ReponsePharmacie\[\]/m);
  });
});
