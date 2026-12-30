// La connexion et Google (2026-12-30).
//
// Ce que ce fichier tient :
//   - le bouton n'est que sur le site patient ;
//   - retour « connecte » : le compte est relu, puis le patient entre ;
//   - retour en erreur : la phrase est dite au-dessus du formulaire.
import { TestBed } from '@angular/core/testing';
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';

import { LoginComponent } from './login.component';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';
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

async function monter(espace: 'front' | 'pro', google: string | null) {
  const auth = {
    login: vi.fn(),
    verifyOtp: vi.fn(),
    fetchCurrentUser: vi.fn(() => of({ id: 'u1', role: 'PATIENT' })),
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
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(google ? { google } : {}) } } },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(LoginComponent);
  await fixture.whenStable();
  return { el: fixture.nativeElement as HTMLElement, auth, navigate };
}

describe('connexion : Google', () => {
  it('le bouton est sur le site patient, pas dans l espace professionnel', async () => {
    expect((await monter('front', null)).el.querySelector('app-bouton-google')).not.toBeNull();
    expect((await monter('pro', null)).el.querySelector('app-bouton-google')).toBeNull();
  });

  it('retour « connecte » : relit le compte puis ouvre l espace patient', async () => {
    const { auth, navigate } = await monter('front', 'connecte');
    expect(auth.fetchCurrentUser).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/patient/dashboard']);
  });

  it('compte existant : dit de se connecter avec le mot de passe puis de lier Google', async () => {
    const { el, auth } = await monter('front', 'compte_existe');
    expect(auth.fetchCurrentUser).not.toHaveBeenCalled();
    expect(el.querySelector('[data-test="message-google"]')?.textContent).toContain('AUTH.GOOGLE.ERR_COMPTE_EXISTE');
  });

  it('un code inconnu ne montre rien', async () => {
    const { el } = await monter('front', 'nimporte-quoi');
    expect(el.querySelector('[data-test="message-google"]')).toBeNull();
  });
});
