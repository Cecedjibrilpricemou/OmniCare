// Les boutons de mise en forme du super-admin (lot B, 2026-12-13).
import { ajouterLien, completerAdresse, mettreEnForme } from './mise-en-forme';

describe('les boutons de mise en forme', () => {
  it('gras et italique entourent la selection, sans ses espaces de bord', () => {
    expect(mettreEnForme('un mot ici', 3, 6, 'gras')).toEqual({ texte: 'un *mot* ici', debut: 4, fin: 7 });
    expect(mettreEnForme('un mot ici', 2, 7, 'italique')).toEqual({ texte: 'un _mot_ ici', debut: 4, fin: 7 });
  });

  it('sans selection, un mot d exemple est insere et selectionne', () => {
    expect(mettreEnForme('Bonjour ', 8, 8, 'gras', 'texte')).toEqual({ texte: 'Bonjour *texte*', debut: 9, fin: 14 });
  });

  it('un titre se pose au debut de la ligne, et un second clic le retire', () => {
    const titre = mettreEnForme('Avant\nMon titre\nApres', 8, 8, 'titre');
    expect(titre.texte).toBe('Avant\n# Mon titre\nApres');
    expect(mettreEnForme(titre.texte, 8, 8, 'titre').texte).toBe('Avant\nMon titre\nApres');
    expect(mettreEnForme('# Mon titre', 3, 3, 'soustitre').texte).toBe('## Mon titre');
  });

  it('les listes numerotent chaque ligne choisie, en sautant les lignes vides', () => {
    const texte = 'un\ndeux\n\ntrois';
    expect(mettreEnForme(texte, 0, texte.length, 'numeros').texte).toBe('1. un\n2. deux\n\n3. trois');
    expect(mettreEnForme(texte, 0, 6, 'puces').texte).toBe('- un\n- deux\n\ntrois');
    expect(mettreEnForme('- un\n- deux', 0, 10, 'puces').texte).toBe('un\ndeux');
  });

  it('une selection qui finit apres un retour a la ligne ne touche pas la ligne suivante', () => {
    expect(mettreEnForme('un\ndeux', 0, 3, 'puces').texte).toBe('- un\ndeux');
  });

  it('l adresse tapee est completee', () => {
    expect(completerAdresse(' www.omnicare.gn ')).toBe('https://www.omnicare.gn');
    expect(completerAdresse('contact@omnicare.gn')).toBe('mailto:contact@omnicare.gn');
    expect(completerAdresse('+224 620 00 00 00')).toBe('tel:+224620000000');
    expect(completerAdresse('/faq')).toBe('/faq');
  });

  it('le lien prend la selection pour texte, ou l adresse sans son prefixe', () => {
    expect(ajouterLien('Lire la FAQ.', 5, 11, '/faq').texte).toBe('Lire [la FAQ](/faq).');
    expect(ajouterLien('Ecrire : ', 9, 9, 'mailto:a@b.gn').texte).toBe('Ecrire : [a@b.gn](mailto:a@b.gn)');
  });
});
