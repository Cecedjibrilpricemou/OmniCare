// Mot de passe oublie, en trois ecrans (2026-11-23) : l'adresse, le code a 6
// chiffres recu par courriel, le nouveau mot de passe deux fois.
//
// Ce que ce fichier tient :
//   - l'adresse donnee, on passe au code, que le compte existe ou non ;
//   - les six chiffres saisis, le code part a la verification ; le bon code
//     mene au nouveau mot de passe avec le jeton dans l'etat de navigation,
//     jamais dans l'adresse ; un mauvais code vide les cases ;
//   - la page du nouveau mot de passe lit ce jeton ; seule une demande
//     perimee renvoie a « mot de passe oublie », un mot de passe refuse par
//     la regle affiche la raison ;
//   - chaque cle existe en francais et en anglais.
import { provideZonelessChangeDetection, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';

import { ForgotPasswordComponent, messageErreurReset } from './forgot-password.component';
import { ResetPasswordComponent } from '../reset-password/reset-password.component';
import { SaisieCodeComponent } from '../../../shared/components/saisie-code/saisie-code.component';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
  toggle(): void {}
}

const JETON = 'ab'.repeat(32);

function monter<T>(composant: Type<T>, auth: Partial<Record<keyof AuthService, unknown>>) {
  TestBed.resetTestingModule();
  const toastr = { error: vi.fn(), success: vi.fn() };
  TestBed.configureTestingModule({
    imports: [composant],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: auth },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: toastr },
    ],
  });
  const fixture = TestBed.createComponent(composant);
  const router = TestBed.inject(Router);
  const naviguer = vi.spyOn(router, 'navigate').mockResolvedValue(true);
  fixture.detectChanges();
  return { fixture, composant: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, toastr, naviguer };
}

describe("l'ecran « mot de passe oublie »", () => {
  it("l'adresse donnee, on passe aux six cases", async () => {
    const forgotPassword = vi.fn(() => of({ expireDansMinutes: 15 }));
    const { fixture, composant, el } = monter(ForgotPasswordComponent, { forgotPassword });
    composant.email = ' Awa@Exemple.gn ';
    composant.onSubmit();
    fixture.detectChanges();
    await fixture.whenStable();

    // Sans cle reCAPTCHA, aucun jeton ne part (null).
    expect(forgotPassword).toHaveBeenCalledWith('awa@exemple.gn', null);
    expect(el.querySelectorAll('.saisie-code__case')).toHaveLength(6);
    expect(el.textContent).toContain('awa@exemple.gn');
  });

  it('le bon code mene au nouveau mot de passe, le jeton dans l etat de navigation', () => {
    const verifierCodeReset = vi.fn(() => of({ jeton: JETON, expireDansMinutes: 10 }));
    const { composant, naviguer } = monter(ForgotPasswordComponent, { verifierCodeReset });
    composant.email = 'awa@exemple.gn';
    composant.etape.set('code');
    composant.verifier('123456');

    expect(verifierCodeReset).toHaveBeenCalledWith('awa@exemple.gn', '123456');
    expect(naviguer).toHaveBeenCalledWith(['/auth/reset-password'], { state: { jeton: JETON } });
  });

  it('un mauvais code : le message du code, et les cases se vident', async () => {
    const verifierCodeReset = vi.fn(() => throwError(() => ({ status: 400, error: { code: 'CODE_RESET_INVALIDE' } })));
    const { fixture, composant, toastr, naviguer } = monter(ForgotPasswordComponent, { verifierCodeReset });
    composant.email = 'awa@exemple.gn';
    composant.etape.set('code');
    fixture.detectChanges();
    await fixture.whenStable();
    const saisie = fixture.debugElement.query((d) => d.componentInstance instanceof SaisieCodeComponent)
      .componentInstance as SaisieCodeComponent;
    saisie.chiffres = '123456'.split('');

    composant.verifier('123456');

    expect(toastr.error).toHaveBeenCalledWith('AUTH.FORGOT.ERR_CODE', 'COMMON.ERROR_TITLE');
    expect(saisie.code).toBe('');
    expect(naviguer).not.toHaveBeenCalled();
  });

  it('le message de chaque echec', () => {
    expect(messageErreurReset({ status: 400, error: { code: 'CODE_RESET_INVALIDE' } })).toBe('AUTH.FORGOT.ERR_CODE');
    expect(messageErreurReset({ status: 429 })).toBe('AUTH.FORGOT.ERR_TROP');
    for (const status of [0, 502, 503, 504]) expect(messageErreurReset({ status })).toBe('AUTH.FORGOT.ERR_RESEAU');
    expect(messageErreurReset({ status: 500 })).toBe('AUTH.RESET.ERR_GENERIC');
  });
});

describe('les six cases', () => {
  it('un code colle se repartit et part a la verification', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SaisieCodeComponent],
      providers: [provideZonelessChangeDetection(), { provide: I18nService, useClass: I18nMaquette }],
    });
    const fixture = TestBed.createComponent(SaisieCodeComponent);
    fixture.detectChanges();
    const complet = vi.fn();
    fixture.componentInstance.complet.subscribe(complet);

    const evenement = new Event('paste') as ClipboardEvent;
    Object.defineProperty(evenement, 'clipboardData', { value: { getData: () => 'Code : 482 913' } });
    fixture.componentInstance.coller(evenement);

    expect(complet).toHaveBeenCalledWith('482913');
    const cases = [...(fixture.nativeElement as HTMLElement).querySelectorAll('input')].map((c) => c.value);
    expect(cases.join('')).toBe('482913');
  });
});

describe("l'ecran du nouveau mot de passe", () => {
  afterEach(() => history.replaceState(null, ''));

  it("lit le jeton dans l'etat de navigation", () => {
    history.replaceState({ jeton: JETON }, '');
    const resetPassword = vi.fn(() => of(undefined));
    const { composant } = monter(ResetPasswordComponent, { resetPassword });
    expect(composant.tokenInvalid()).toBe(false);

    composant.nouveauMotDePasse = composant.confirmMotDePasse = 'abcdefgh2345';
    composant.onSubmit();
    expect(resetPassword).toHaveBeenCalledWith(JETON, 'abcdefgh2345');
    expect(composant.success()).toBe(true);
  });

  it('sans jeton : la demande est perimee', () => {
    const { composant } = monter(ResetPasswordComponent, {});
    expect(composant.tokenInvalid()).toBe(true);
  });

  it('une demande perimee renvoie a « mot de passe oublie »', () => {
    history.replaceState({ jeton: JETON }, '');
    const resetPassword = vi.fn(() => throwError(() => ({ status: 400, error: { code: 'JETON_RESET_INVALIDE' } })));
    const { composant } = monter(ResetPasswordComponent, { resetPassword });
    composant.nouveauMotDePasse = composant.confirmMotDePasse = 'abcdefgh2345';
    composant.onSubmit();
    expect(composant.tokenInvalid()).toBe(true);
  });

  it('un mot de passe refuse par la regle affiche la raison, sans tout recommencer', () => {
    history.replaceState({ jeton: JETON }, '');
    const raison = 'Le mot de passe doit contenir au moins 12 caracteres';
    const resetPassword = vi.fn(() => throwError(() => ({ status: 400, error: { error: raison } })));
    const { composant, toastr } = monter(ResetPasswordComponent, { resetPassword });
    composant.nouveauMotDePasse = composant.confirmMotDePasse = 'abcd2345';
    composant.onSubmit();
    expect(composant.tokenInvalid()).toBe(false);
    expect(toastr.error).toHaveBeenCalledWith(raison, 'COMMON.ERROR_TITLE');
  });
});

describe('les textes', () => {
  it('chaque cle existe en francais et en anglais', () => {
    const fichiers = ['forgot-password/forgot-password.component.html', 'forgot-password/forgot-password.component.ts'];
    const source = fichiers
      .map((f) => readFileSync(join(process.cwd(), 'src', 'app', 'features', 'auth', f), 'utf8'))
      .join('\n');
    const cles = new Set(source.match(/AUTH\.(FORGOT|RESET|LOGIN)\.[A-Z_]+/g));
    expect(cles.size).toBeGreaterThan(10);
    for (const lg of ['fr', 'en']) {
      const d = JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
      for (const cle of cles) {
        const v = cle.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], d);
        expect(typeof v, `${lg} ${cle}`).toBe('string');
      }
    }
  });
});
