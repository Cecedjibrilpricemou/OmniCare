// La fenetre du profil garde la meme taille, quelle que soit la section.
//
// Le defaut qui a mene ici (2026-12-13) : avec une hauteur seulement
// maximale, la fenetre prenait la hauteur de chaque section, et retrecissait
// ou grandissait a chaque clic dans le menu (profil, mot de passe,
// notifications, appareils, code d'application). Elle est partagee par tous
// les espaces : la regle vaut partout.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const scss = readFileSync(
  join(process.cwd(), 'src', 'app', 'shared', 'components', 'profil-modal', 'profil-modal.component.scss'),
  'utf8',
).replace(/\r\n/g, '\n');

/** Le bloc de premier niveau `.bb-profil-modal { ... }`, sans ses sous-blocs. */
function declarationsDuBloc(): string {
  const debut = scss.indexOf('\n.bb-profil-modal {');
  expect(debut).toBeGreaterThan(-1);
  let profondeur = 0;
  let propres = '';
  for (let i = scss.indexOf('{', debut); i < scss.length; i++) {
    const c = scss[i];
    if (c === '{') { profondeur++; continue; }
    if (c === '}') { profondeur--; if (profondeur === 0) break; continue; }
    if (profondeur === 1) propres += c;
  }
  return propres;
}

describe('la taille de la fenetre du profil', () => {
  const propres = declarationsDuBloc();

  it('a une hauteur fixe, pas seulement maximale', () => {
    expect(propres).toMatch(/^\s*height:\s*min\(88vh,\s*680px\);/m);
    expect(propres).not.toMatch(/^\s*max-height:/m);
  });

  it('a une largeur fixe', () => {
    expect(propres).toMatch(/^\s*width:\s*min\(760px,\s*100%\);/m);
  });

  it('fait defiler le contenu plutot que de grandir', () => {
    expect(propres).toMatch(/grid-template-rows:\s*minmax\(0,\s*1fr\);/);
    expect(scss).toMatch(/&__content \{[^}]*overflow-y:\s*auto;/);
  });

  it('garde aussi une hauteur fixe sur petit ecran', () => {
    const mobile = scss.slice(scss.indexOf('@media (max-width: 720px)'));
    expect(mobile).toMatch(/^\s*height:\s*92vh;/m);
    expect(mobile).toMatch(/grid-template-rows:\s*auto minmax\(0,\s*1fr\);/);
    expect(mobile.slice(0, mobile.indexOf('&__rail'))).not.toMatch(/max-height/);
  });
});
