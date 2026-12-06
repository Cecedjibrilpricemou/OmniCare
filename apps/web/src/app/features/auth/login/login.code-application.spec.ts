// Securite S1d : la seconde etape de connexion d'un compte du back-office.
//
// Ce que ce fichier tient :
//   - le serveur demande le code de l'application : l'ecran le dit, sans
//     adresse e-mail ni « renvoyer le code » (rien n'est parti) ;
//   - sans telephone, un code de secours se tape a la place ;
//   - un professionnel garde son code par courriel.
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
import { ESPACE_APPLICATION } from '../../../core/espace/espace-application';

/** La page d'arrivee apres la connexion : vide, elle ne sert qu'au routeur. */
@Component({ standalone: true, template: '' })
class PageVide {}

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
  toggle = vi.fn();
  setLang = vi.fn();
}

async function monter(methode: 'APPLICATION' | undefined, espace: 'admin' | 'pro' = 'admin') {
  const auth = {
    login: vi.fn(() => of({ requiresOtp: true, email: 'mamadou@exemple.gn', expiresInMinutes: 10, message: '', ...(methode ? { methode } : {}) })),
    verifyOtp: vi.fn(() => of({ role: 'ADMIN_NATIONAL' })),
    userRole: signal(null),
    currentUser: signal(null),
    doitChangerMotDePasse: signal(false),
    logout: vi.fn(),
  };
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
      { provide: ToastrService, useValue: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } },
      { provide: ESPACE_APPLICATION, useValue: espace },
    ],
  });
  const fixture = TestBed.createComponent(LoginComponent);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  c.formData = { identifiant: 'mamadou@exemple.gn', motDePasse: 'Bon-Mot-De-Passe-2026' };
  c.onSubmit();
  fixture.detectChanges();
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = async () => { fixture.detectChanges(); await fixture.whenStable(); return el; };
  return { c, el, auth, rendre };
}

describe('connexion : code de l application (back-office)', () => {
  it('le dit, sans adresse e-mail ni « renvoyer le code »', async () => {
    const { c, el } = await monter('APPLICATION');
    expect(c.methodeCode()).toBe('APPLICATION');
    expect(el.textContent).toContain('AUTH.LOGIN.APP_SUBTITLE');
    expect(el.textContent).not.toContain('mamadou@exemple.gn');
    expect(el.textContent).not.toContain('AUTH.LOGIN.OTP_RESEND');
    expect(el.textContent).toContain('AUTH.LOGIN.UTILISER_SECOURS');
  });

  it('sans telephone, un code de secours a la place', async () => {
    const { c, el, auth, rendre } = await monter('APPLICATION');
    c.basculerCodeSecours();
    await rendre();
    expect(el.querySelector('#code-secours')).not.toBeNull();
    expect(el.querySelectorAll('.otp-digit-input')).toHaveLength(0);
    c.codeSecours = 'abc';
    expect(c.codePret()).toBe(false);
    c.codeSecours = ' k7qm-3xpa ';
    expect(c.codePret()).toBe(true);
    c.verifyOtp();
    expect(auth.verifyOtp).toHaveBeenCalledWith('mamadou@exemple.gn', 'k7qm-3xpa');
  });

  it('revenir en arriere efface le mode secours', async () => {
    const { c } = await monter('APPLICATION');
    c.basculerCodeSecours();
    c.cancelOtp();
    expect(c.modeSecours()).toBe(false);
    expect(c.codeSecours).toBe('');
  });

  it('un professionnel garde son code par courriel', async () => {
    const { c, el } = await monter(undefined, 'pro');
    expect(c.methodeCode()).toBe('EMAIL');
    expect(el.textContent).toContain('mamadou@exemple.gn');
    expect(el.textContent).toContain('AUTH.LOGIN.OTP_RESEND');
    expect(el.textContent).not.toContain('AUTH.LOGIN.UTILISER_SECOURS');
  });
});
