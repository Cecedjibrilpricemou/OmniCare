// Le bon de remise imprime (EF-10-06) : le QR, le code lisible, et rien de
// medical — le papier voyage a moto et peut se perdre.
import { codeLisible, htmlBonDeRemise } from './bon-de-remise';

const TEXTES = {
  titre: 'Bon de remise', commande: 'Commande', pour: 'Pour', articles: 'article(s)',
  code: 'Code a 6 chiffres :', consigne: 'Client : scannez ce QR code.',
};

describe('le bon de remise imprime', () => {
  it('porte le numero, le prenom, le nombre d articles, le QR et le code lisible', async () => {
    const html = await htmlBonDeRemise({
      idCourse: 'co-1', numeroCommande: 'CM-2026-000001', prenomClient: 'Awa', nombreArticles: 3,
      lien: 'https://omnicare.exemple.test/patient/reception?j=JETON', code: '123456',
    }, TEXTES);
    expect(html).toContain('CM-2026-000001');
    expect(html).toContain('Awa');
    expect(html).toContain('3 article(s)');
    expect(html).toContain('123 456');
    expect(html).toMatch(/<img src="data:image\/png;base64,/);
    // Le jeton n'est que dans le QR : jamais en clair sur le papier.
    expect(html).not.toContain('JETON');
  });

  it('echappe le prenom : un nom saisi ne devient pas du HTML', async () => {
    const html = await htmlBonDeRemise({
      idCourse: 'co-1', numeroCommande: 'CM-1', prenomClient: '<b>Awa</b>', nombreArticles: 1,
      lien: 'https://x.test/patient/reception?j=J', code: '000001',
    }, TEXTES);
    expect(html).toContain('&lt;b&gt;Awa&lt;/b&gt;');
    expect(html).not.toContain('<b>Awa</b>');
  });

  it('coupe le code en deux groupes de trois chiffres', () => {
    expect(codeLisible('012345')).toBe('012 345');
    expect(codeLisible('12345')).toBe('12345');
  });
});
