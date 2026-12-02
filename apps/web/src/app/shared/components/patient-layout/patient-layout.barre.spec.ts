// La barre du patient (2026-12-02) : en tete, sa photo et son nom, plus le nom
// ni le logo de sa structure.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const GABARIT = readFileSync(
  join(process.cwd(), 'src', 'app', 'shared', 'components', 'patient-layout', 'patient-layout.component.html'),
  'utf8',
);

describe('la barre du patient', () => {
  it('ne montre plus la structure en tete', () => {
    expect(GABARIT).not.toContain('<app-brand');
  });

  it('montre sa photo, son nom, et ouvre son profil', () => {
    const tete = GABARIT.slice(GABARIT.indexOf('bb-nav__brand'), GABARIT.indexOf('bb-nav__section'));
    expect(tete).toContain('class="bb-nav__moi-photo" [photoUrl]="currentUser()?.photoUrl"');
    expect(tete).toContain('{{ currentUser()?.prenom }} {{ currentUser()?.nom }}');
    expect(tete).toContain('(click)="showProfil.set(true)"');
  });
});
