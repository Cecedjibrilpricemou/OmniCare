// La lecture d'un tableur pour l'import du registre des medicaments.
//
// Ce que ce fichier tient :
//   - un .xlsx se lit sans bibliotheque Excel : textes partages, textes en
//     ligne, nombres, cases vides et lignes vides gardent leur place ;
//   - un CSV d'Excel en francais (point-virgule, BOM, guillemets) se lit ;
//   - les colonnes d'un registre se devinent, sans deviner au hasard ;
//   - le CSV envoye a l'API garde les numeros de ligne du tableur.
import { zipSync, strToU8 } from 'fflate';

import {
  devinerCorrespondance,
  indexDeColonne,
  lireCsv,
  lireXlsx,
  trouverEntete,
  versCsvCatalogue,
} from './tableur';

/** Un classeur minimal, tel qu'Excel l'ecrit. */
function classeur(lignesXml: string, partages: string[]): Uint8Array {
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  return zipSync({
    'xl/workbook.xml': strToU8(`<workbook ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Registre" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<sst ${ns}>${partages.map((p) => `<si><t>${p}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet ${ns}><sheetData>${lignesXml}</sheetData></worksheet>`),
  });
}

describe('lire un classeur Excel', () => {
  it('lit textes partages, textes en ligne, nombres, cases et lignes vides a leur place', () => {
    const xlsx = classeur(
      '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' +
      // ligne 2 vide : absente du fichier
      '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="C3" t="s"><v>2</v></c></row>' +
      '<row r="4"><c r="A4" t="inlineStr"><is><t>Amoxicilline 500 mg</t></is></c><c r="B4"><v>2500</v></c><c r="C4" t="s"><v>3</v></c></row>',
      ['REGISTRE NATIONAL', 'Désignation', 'N° AMM', 'GN-2024-0042'],
    );
    expect(lireXlsx(xlsx)).toEqual([
      ['REGISTRE NATIONAL'],
      [],
      ['Désignation', '', 'N° AMM'],
      ['Amoxicilline 500 mg', '2500', 'GN-2024-0042'],
    ]);
  });

  it("refuse un fichier qui n'est pas un classeur", () => {
    expect(() => lireXlsx(new Uint8Array([1, 2, 3]))).toThrow(/classeur Excel/);
  });

  it('convertit les lettres de colonne', () => {
    expect([indexDeColonne('A1'), indexDeColonne('C7'), indexDeColonne('Z2'), indexDeColonne('AA10')]).toEqual([0, 2, 25, 26]);
  });
});

describe('lire un CSV', () => {
  it("lit le CSV d'Excel en francais : BOM, point-virgule, guillemets et point-virgule dans un champ", () => {
    expect(lireCsv('﻿libelle;dci\r\n"Sirop; enfant";"paracétamol ""fort"""\r\n')).toEqual([
      ['libelle', 'dci'],
      ['Sirop; enfant', 'paracétamol "fort"'],
    ]);
  });

  it("deduit le separateur meme sous un titre qui n'en contient aucun", () => {
    expect(lireCsv('REGISTRE NATIONAL\n\nN° AMM;Désignation\nGN-1;Amoxicilline')).toEqual([
      ['REGISTRE NATIONAL'], [''], ['N° AMM', 'Désignation'], ['GN-1', 'Amoxicilline'],
    ]);
  });

  it('lit un CSV a virgules', () => {
    expect(lireCsv('libelle,dosage\nX,500mg')).toEqual([['libelle', 'dosage'], ['X', '500mg']]);
  });
});

describe('les colonnes du registre', () => {
  it("devine les intitules d'un registre officiel, accents et ponctuation ignores", () => {
    const corr = devinerCorrespondance(['N° AMM', 'Dénomination', 'DCI', 'Forme galénique', 'Dosage', 'Nom commercial', 'Prix public']);
    expect(corr).toMatchObject({ numeroAmm: 0, libelle: 1, dci: 2, forme: 3, dosage: 4, nomCommercial: 5, prixUnitaireGnf: 6, categorie: -1 });
  });

  it("ne devine pas au hasard : « Type » n'est pas la categorie, une colonne ne sert qu'une fois", () => {
    const corr = devinerCorrespondance(['Type', 'Nom']);
    expect(corr.categorie).toBe(-1);
    expect(corr.libelle).toBe(1);
    expect(corr.nomCommercial).toBe(-1);
  });

  it("trouve l'en-tete sous une ligne de titre", () => {
    expect(trouverEntete([['REGISTRE NATIONAL'], [], ['Désignation', 'DCI', 'N° AMM']])).toBe(2);
  });

  it('construit le CSV attendu par l API, avec les numeros de ligne du tableur', () => {
    const lignes = [['REGISTRE'], ['Désignation', 'N° AMM', 'Remarque'], ['Sirop; enfant', 'GN-1', 'x'], [], ['Amoxicilline\n500 mg', 'GN-2', 'y']];
    const corr = devinerCorrespondance(lignes[1]!);
    const csv = versCsvCatalogue(lignes, 1, corr);
    const physiques = csv.split('\n');
    // Ligne 1 vide (le titre), en-tete en ligne 2 : comme dans le tableur.
    expect(physiques[0]).toBe('');
    expect(physiques[1]).toBe('libelle;numeroAmm');
    expect(physiques[2]).toBe('"Sirop; enfant";GN-1');
    expect(physiques[3]).toBe(';');
    // Un retour a la ligne dans une case ne decale pas les lignes suivantes.
    expect(physiques[4]).toBe('Amoxicilline 500 mg;GN-2');
  });
});
