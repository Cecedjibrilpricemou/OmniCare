// Connexion avec Google, dans le profil du patient (2026-12-30).
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';

import { CompteGoogleComponent } from './compte-google.component';
import { AuthService } from '../../../../core/services/auth.service';
import { I18nService } from '../../../../shared/services/i18n.service';

async function monter(utilisateur: { googleLie?: boolean; motDePasseChoisi?: boolean }, google: string | null = null) {
  const auth = {
    currentUser: signal({ id: 'u1', role: 'PATIENT', ...utilisateur }),
    lierGoogle: vi.fn(() => of('https://accounts.google.com/o/oauth2/v2/auth?state=x')),
    detacherGoogle: vi.fn(() => of({})),
    fetchCurrentUser: vi.fn(() => of({})),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CompteGoogleComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useValue: { t: (cle: string) => cle, lang: signal('fr') } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(google ? { google } : {}) } } },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(CompteGoogleComponent);
  const c = fixture.componentInstance;
  c.partir = vi.fn();
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const cliquer = async (test: string) => {
    (el.querySelector(`[data-test="${test}"]`) as HTMLButtonElement).click();
    await fixture.whenStable();
  };
  return { c, el, auth, toastr, navigate, cliquer };
}

describe('profil : connexion avec Google', () => {
  it('non lie : « Lier » part vers l adresse donnee par l API', async () => {
    const { c, el, auth, cliquer } = await monter({ googleLie: false });
    expect(el.querySelector('[data-test="etat-google"]')?.textContent).toContain('AUTH.GOOGLE.PROFIL_NON_LIE');
    await cliquer('lier-google');
    expect(auth.lierGoogle).toHaveBeenCalledTimes(1);
    expect(c.partir).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=x');
  });

  it('lie, avec un mot de passe : « Detacher » detache', async () => {
    const { el, auth, toastr, cliquer } = await monter({ googleLie: true, motDePasseChoisi: true });
    expect(el.querySelector('[data-test="etat-google"]')?.textContent).toContain('AUTH.GOOGLE.PROFIL_LIE');
    await cliquer('detacher-google');
    expect(auth.detacherGoogle).toHaveBeenCalledTimes(1);
    expect(toastr.success).toHaveBeenCalledWith('AUTH.GOOGLE.PROFIL_DETACHE_OK');
  });

  it('lie, sans mot de passe choisi : pas de « Detacher », la phrase dit pourquoi', async () => {
    const { el } = await monter({ googleLie: true, motDePasseChoisi: false });
    expect(el.querySelector('[data-test="detacher-google"]')).toBeNull();
    expect(el.querySelector('[data-test="sans-mot-de-passe"]')?.textContent).toContain('AUTH.GOOGLE.PROFIL_SANS_MDP');
  });

  it('retour « lie » : le dit, relit le compte, et nettoie l adresse', async () => {
    const { auth, toastr, navigate } = await monter({ googleLie: true }, 'lie');
    expect(toastr.success).toHaveBeenCalledWith('AUTH.GOOGLE.PROFIL_LIE_OK');
    expect(auth.fetchCurrentUser).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { google: null }, replaceUrl: true }));
  });

  it('retour en erreur : la phrase du code', async () => {
    const { el } = await monter({ googleLie: false }, 'deja_lie');
    expect(el.querySelector('[data-test="erreur-google"]')?.textContent).toContain('AUTH.GOOGLE.ERR_DEJA_LIE');
  });

  it('Google indisponible : le dit, sans partir', async () => {
    const { c, el, auth, cliquer } = await monter({ googleLie: false });
    auth.lierGoogle.mockReturnValue(throwError(() => ({ status: 503 })));
    await cliquer('lier-google');
    expect(c.partir).not.toHaveBeenCalled();
    expect(el.querySelector('[data-test="erreur-google"]')?.textContent).toContain('AUTH.GOOGLE.ERR_INDISPONIBLE');
  });
});
