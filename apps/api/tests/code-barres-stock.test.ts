// Le code-barres tel que la douchette le tape (2026-11-28).
//
// Une douchette se comporte comme un clavier : certaines ajoutent un espace
// ou un retour a la fin. Le schema les retire, et refuse ce qui n'est pas un
// code-barres (un nom de produit tape par erreur dans le champ, par exemple).
import { codeBarresSchema, creerProduitOfficineSchema, rangementStockSchema } from '../src/validators/api.schemas';

describe('codeBarresSchema', () => {
  it('garde un EAN-13 tel quel', () => {
    expect(codeBarresSchema.parse('3400930000017')).toBe('3400930000017');
  });

  it('retire les espaces et le retour ajoutes par la douchette', () => {
    expect(codeBarresSchema.parse(' 3400930000017' + String.fromCharCode(13, 10))).toBe('3400930000017');
    expect(codeBarresSchema.parse('340 0930 000017')).toBe('3400930000017');
  });

  it('retablit les chiffres d une douchette branchee sur un clavier francais', () => {
    expect(codeBarresSchema.parse('"\'ààç"ààààà&è')).toBe('3400930000017');
  });

  it('accepte un code alphanumerique (Code 128)', () => {
    expect(codeBarresSchema.parse('VE-2026-000123')).toBe('VE-2026-000123');
  });

  it('refuse ce qui n est pas un code-barres', () => {
    expect(codeBarresSchema.safeParse('123').success).toBe(false);
    expect(codeBarresSchema.safeParse('Doliprane à 500').success).toBe(false);
    expect(codeBarresSchema.safeParse('1'.repeat(41)).success).toBe(false);
    expect(codeBarresSchema.safeParse('<script>').success).toBe(false);
  });
});

describe('le code-barres dans les formulaires', () => {
  it('le rangement accepte un code, ou null pour le retirer', () => {
    expect(rangementStockSchema.parse({ codeBarres: ' 3400930000017 ' })).toEqual({ codeBarres: '3400930000017' });
    expect(rangementStockSchema.parse({ codeBarres: null })).toEqual({ codeBarres: null });
  });

  it('la creation d un produit accepte le code de la boite scannee', () => {
    const dto = creerProduitOfficineSchema.parse({
      libelle: 'Lait Guigoz 1er age', categorie: 'LAIT_INFANTILE', prixUnitaireGnf: 95000, codeBarres: '7613035000000',
    });
    expect(dto.codeBarres).toBe('7613035000000');
  });
});
