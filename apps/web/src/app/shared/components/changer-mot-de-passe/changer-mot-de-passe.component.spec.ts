// Changer son mot de passe depuis le profil de la structure (2026-12-05).
//
// Ce que ce fichier tient :
//   - l'ancien mot de passe est exige ; 12 caracteres hors patient ; les deux
//     saisies du nouveau doivent concorder : rien ne part sinon ;
//   - envoye : les champs se vident, reussite ou echec ;
//   - l'erreur du serveur est dite sous les champs.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';

import { ChangerMotDePasseComponent } from './changer-mot-de-passe.component';
import { I18nService } from '../../services/i18n.service';
import { AuthService } from '../../../core/services/auth.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter(reponse: unknown = of({})) {
  const changerMotDePasse = vi.fn(() => reponse);
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ChangerMotDePasseComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AuthService, useValue: { currentUser: signal({ role: 'PHARMACIEN' }), changerMotDePasse } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: toastr },
    ],
  });
  const fixture = TestBed.createComponent(ChangerMotDePasseComponent);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  const remplir = (ancien: string, nouveau: string, confirmation = nouveau) => {
    c.ancien.set(ancien); c.nouveau.set(nouveau); c.confirmation.set(confirmation);
  };
  return { fixture, c, remplir, changerMotDePasse, toastr };
}

describe('changer son mot de passe', () => {
  it('sans l ancien, trop court, ou deux saisies differentes : rien ne part', () => {
    const { c, remplir, changerMotDePasse } = monter();
    remplir('', 'un-mot-de-passe-long');
    c.envoyer();
    expect(c.erreur()).toBe('PROFIL_MODAL.ERR_OLD_PWD_REQUIRED');
    remplir('ancien', 'court');
    c.envoyer();
    expect(c.erreur()).toBe('PROFIL_MODAL.ERR_PWD_SHORT');
    remplir('ancien', 'un-mot-de-passe-long', 'un-autre-mot-de-passe');
    c.envoyer();
    expect(c.erreur()).toBe('PROFIL_MODAL.ERR_PWD_MATCH');
    expect(changerMotDePasse).not.toHaveBeenCalled();
  });

  it('envoye : la route du compte, puis les champs se vident', () => {
    const { c, remplir, changerMotDePasse, toastr } = monter();
    remplir('ancien', 'un-mot-de-passe-long');
    c.envoyer();
    expect(changerMotDePasse).toHaveBeenCalledWith({ ancienMotDePasse: 'ancien', nouveauMotDePasse: 'un-mot-de-passe-long' });
    expect(toastr.success).toHaveBeenCalled();
    expect([c.ancien(), c.nouveau(), c.confirmation()]).toEqual(['', '', '']);
  });

  it('refuse par le serveur : l erreur est dite, et les champs se vident aussi', () => {
    const { c, remplir } = monter(throwError(() => ({ error: { error: 'Ancien mot de passe incorrect' } })));
    remplir('faux', 'un-mot-de-passe-long');
    c.envoyer();
    expect(c.erreur()).toBe('Ancien mot de passe incorrect');
    expect(c.ancien()).toBe('');
  });
});
