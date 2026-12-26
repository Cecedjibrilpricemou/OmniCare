// La connexion et la case « Je ne suis pas un robot ».
//
// Ce que ce fichier tient :
//   - sans cle de site, la connexion part comme avant, sans en-tete ;
//   - avec une cle, non cochee : le site le dit et n'appelle pas le serveur ;
//   - cochee : le jeton part avec la connexion, et ne resert pas.
import { TestBed } from '@angular/core/testing';
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';

import { LoginComponent } from './login.component';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { PlateformeService } from '../../../shared/services/plateforme.service';
import { ESPACE_APPLICATION } from '../../../core/espace/espace-application';

@Component({ standalone: true, template: '' })
class PageVide {}

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
  toggle = vi.fn();
  setLang = vi.fn();
  appliquerTextes = vi.fn();
}

function monter(cleSite: string | null) {
  const auth = {
    login: vi.fn(() => of({ requiresOtp: true, email: 'mamadou@exemple.gn', expiresInMinutes: 10, message: '' })),
    verifyOtp: vi.fn(),
    userRole: signal(null),
    currentUser: signal(null),
    doitChangerMotDePasse: signal(false),
    logout: vi.fn(),
  };
  const toastr = { error: vi.fn(), success: vi.fn(), warning: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [LoginComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      provideRouter([{ path: '**', component: PageVide }]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: auth },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: toastr },
      { provide: ESPACE_APPLICATION, useValue: 'front' },
    ],
  });
  const plateforme = TestBed.inject(PlateformeService);
  (plateforme as unknown as { recaptchaSignal: { set(v: string | null): void } }).recaptchaSignal.set(cleSite);
  const fixture = TestBed.createComponent(LoginComponent);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  c.formData = { identifiant: '620000000', motDePasse: 'Bon-Mot-De-Passe-2026' };
  return { c, auth, toastr };
}

describe('connexion : la case « Je ne suis pas un robot »', () => {
  it('sans cle de site : la connexion part, sans jeton', () => {
    const { c, auth } = monter(null);
    c.onSubmit();
    expect(auth.login).toHaveBeenCalledWith(c.formData, null);
  });

  it('avec une cle, case non cochee : le site le dit, sans appeler le serveur', () => {
    const { c, auth, toastr } = monter('cle-de-site-de-test');
    c.onSubmit();
    expect(auth.login).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalledWith('AUTH.RECAPTCHA_COCHER', 'AUTH.LOGIN.ERR_TITLE');
  });

  it('case cochee : le jeton part avec la connexion, puis il est oublie', () => {
    const { c, auth } = monter('cle-de-site-de-test');
    c.jetonRecaptcha = 'jeton-de-google';
    c.onSubmit();
    expect(auth.login).toHaveBeenCalledWith(c.formData, 'jeton-de-google');
    expect(c.jetonRecaptcha).toBeNull();
  });
});
