// Une douchette branchee sur un ordinateur en clavier francais (AZERTY) tape
// « & é " ' ( - è _ ç à » au lieu de « 1 2 3 4 5 6 7 8 9 0 ». Le scan ne
// trouvait alors jamais le produit.
import { codeScanne } from './code-scanne';

describe('codeScanne', () => {
  it('retablit les chiffres tapes par une douchette sur un clavier AZERTY', () => {
    // 3400930000017 lu sur un poste en francais.
    expect(codeScanne('"\'ààç"ààààà&è')).toBe('3400930000017');
    expect(codeScanne('&é"\'(-è_çà')).toBe('1234567890');
  });

  it('laisse un code deja en chiffres, et retire les espaces et le retour', () => {
    expect(codeScanne('3400930000017')).toBe('3400930000017');
    expect(codeScanne(' 3400930000017\r\n')).toBe('3400930000017');
  });

  it('ne touche ni a un code a lettres, ni a un nom de produit', () => {
    expect(codeScanne('VE-2026-000123')).toBe('VE-2026-000123');
    expect(codeScanne('doliprane')).toBe('doliprane');
    expect(codeScanne('Crème à l\'aloé')).toBe('Crèmeàl\'aloé');
  });

  it('un tiret entre des chiffres reste un tiret', () => {
    expect(codeScanne('123-456')).toBe('123-456');
  });
});
