// La page « Parametres » (lot A, 2026-12-15).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { ParametresStructureComponent } from './parametres-structure.component';
import { GROUPES_PARAMETRES } from './groupes-parametres';
import { parametresDirecteur, parametresPharmacie } from '../../../core/navigation/parametres-structure';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter(groupes = parametresPharmacie()) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ParametresStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: I18nService, useClass: I18nMaquette },
      { provide: GROUPES_PARAMETRES, useValue: of(groupes) },
    ],
  });
  const fixture = TestBed.createComponent(ParametresStructureComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('la page Parametres', () => {
  it('montre un bloc par theme et une carte par reglage, chacune un lien', () => {
    const el = monter();
    expect([...el.querySelectorAll('[data-groupe]')].map((g) => g.getAttribute('data-groupe')))
      .toEqual(['IDENTITE', 'NOTIFICATIONS', 'PUBLIC', 'ORGANISATION', 'STOCK', 'ARGENT', 'SECURITE', 'DONNEES', 'DOSSIER']);
    const carte = el.querySelector('[data-carte="/pharmacien/equipes"]') as HTMLAnchorElement;
    expect(carte.getAttribute('href')).toBe('/pharmacien/equipes');
    expect(carte.textContent).toContain('PARAMETRES.CARTE_EQUIPES');
    expect(carte.textContent).toContain('PARAMETRES.DESC_EQUIPES');
  });

  it('les cartes suivent la structure : une clinique a ses regles de caisse et ses assurances', () => {
    const el = monter(parametresDirecteur('CLINIQUE', false));
    expect(el.querySelector('[data-carte="/hopital/regles-caisse"]')).not.toBeNull();
    // 2026-12-26 : le tiers payant vaut pour toute structure qui a une convention.
    expect(el.querySelector('[data-carte="/hopital/assurances"]')).not.toBeNull();
    // Tant que la structure n est pas connue, ni caisse ni assurances.
    const inconnue = monter(parametresDirecteur(null, false));
    expect(inconnue.querySelector('[data-carte="/hopital/assurances"]')).toBeNull();
  });

  it('rappelle que le compte personnel reste dans Mon compte', () => {
    const el = monter();
    expect(el.querySelector('[data-role="mon-compte"]')?.textContent).toContain('PARAMETRES.NOTE_MON_COMPTE');
  });
});
