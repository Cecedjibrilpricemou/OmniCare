// « Le client renonce » (2026-11-29) : le bouton de l'attente de paiement
// ouvre la boite d'annulation. Elle s'ouvrait DERRIERE l'attente (z-index
// 1000 contre 1200) : le pharmacien croyait que le bouton ne faisait rien.
//
// Une superposition ne se voit pas dans un DOM de test : on compare donc les
// deux valeurs la ou elles sont ecrites.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function zIndex(fichier: string, bloc: string, apres = ''): number {
  const texte = readFileSync(join(process.cwd(), fichier), 'utf8');
  const debut = texte.indexOf(bloc, Math.max(0, texte.indexOf(apres)));
  expect(debut, `${bloc} dans ${fichier}`).toBeGreaterThanOrEqual(0);
  const m = /z-index:\s*(\d+)/.exec(texte.slice(debut, debut + 400));
  expect(m, `z-index de ${bloc}`).not.toBeNull();
  return Number(m![1]);
}

describe('caisse : le client renonce', () => {
  it('la boite d annulation passe au-dessus de l attente de paiement', () => {
    const attente = zIndex('src/styles/_paiement.scss', '&__voile {', '.bb-caisse {');
    const annulation = zIndex('src/app/features/pharmacien/caisse/caisse.component.scss', '&__annulation-voile {');
    expect(annulation).toBeGreaterThan(attente);
  });
});
