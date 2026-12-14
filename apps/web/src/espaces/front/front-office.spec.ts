// Le front-office (V2, docs/V2-TROIS-ESPACES.md).
//
// Ce que ce fichier tient :
//   - seuls les patients y ont un espace ; l'inscription y est ;
//   - chaque espace de metier de l'espace professionnel a son renvoi depuis
//     l'ancienne adresse, vers la meme page ;
//   - l'administration n'a ni ecran ni renvoi : la page introuvable ;
//   - l'adresse de chaque espace se deduit de la page, en production, en
//     test et sur un poste de developpement ;
//   - un professionnel qui se connecte ici apprend l'adresse de son espace ;
//     un administrateur, non.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type Route } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';

import { ANCIENNES_ADRESSES_PRO, ROUTES_FRONT_OFFICE } from './routes';
import { ROUTES_ESPACE_PRO } from '../pro/routes';
import { espaceGuard } from '../../app/core/guards/espace.guard';
import { roleGuard } from '../../app/core/guards/role.guard';
import { versEspaceProGuard } from '../../app/core/guards/vers-espace-pro.guard';
import { adresseDeLEspace } from '../../app/core/espace/adresses-espaces';
import { ESPACE_APPLICATION } from '../../app/core/espace/espace-application';
import { AuthService } from '../../app/core/services/auth.service';
import { I18nService } from '../../app/shared/services/i18n.service';
import { LoginComponent } from '../../app/features/auth/login/login.component';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, params?: Record<string, unknown>): string { return params ? `${cle} ${JSON.stringify(params)}` : cle; }
}

const lieu = (hostname: string, port = '', protocol = 'https:') => ({ hostname, port, protocol });

describe('le front-office : ses routes', () => {
  it('seuls les patients y ont un espace, garde d espace avant garde de role', () => {
    const gardees = ROUTES_FRONT_OFFICE.filter((r) => Array.isArray(r.data?.['roles']));
    expect(gardees.map((r) => [r.path, r.data!['roles']])).toEqual([['patient', ['PATIENT']]]);
    const gardes = gardees[0]!.canActivate!;
    expect(gardes.indexOf(espaceGuard)).toBeLessThan(gardes.indexOf(roleGuard));
  });

  it('chaque espace de metier de l espace professionnel a son renvoi', () => {
    const espacesPro = ROUTES_ESPACE_PRO
      .map((r) => r.path)
      .filter((p): p is string => !!p && !['auth', 'unauthorized', '**'].includes(p));
    expect([...ANCIENNES_ADRESSES_PRO].sort()).toEqual(espacesPro.sort());
    for (const chemin of ANCIENNES_ADRESSES_PRO) {
      expect(ROUTES_FRONT_OFFICE.find((r) => r.path === chemin)?.canActivate).toEqual([versEspaceProGuard]);
    }
  });

  it("l'administration n'a ni ecran ni renvoi : la page introuvable", () => {
    const chemins = (routes: Route[]): string[] => routes.flatMap((r) => [r.path ?? '', ...chemins(r.children ?? [])]);
    expect(chemins(ROUTES_FRONT_OFFICE).filter((c) => /^admin(\/|$)/.test(c))).toEqual([]);
    expect(ROUTES_FRONT_OFFICE.at(-1)!.path).toBe('**');
    expect(ROUTES_FRONT_OFFICE.at(-1)!.canActivate).toBeUndefined();
  });
});

describe("l'adresse de chaque espace", () => {
  it('en production', () => {
    for (const depuis of ['omnicare.pariso.tech', 'pro.omnicare.pariso.tech', 'admin.omnicare.pariso.tech']) {
      expect(adresseDeLEspace('front', lieu(depuis))).toBe('https://omnicare.pariso.tech');
      expect(adresseDeLEspace('pro', lieu(depuis))).toBe('https://pro.omnicare.pariso.tech');
      expect(adresseDeLEspace('admin', lieu(depuis))).toBe('https://admin.omnicare.pariso.tech');
    }
  });

  it("sur l'environnement de test", () => {
    for (const depuis of ['test.omnicare.pariso.tech', 'pro-test.omnicare.pariso.tech', 'admin-test.omnicare.pariso.tech']) {
      expect(adresseDeLEspace('front', lieu(depuis))).toBe('https://test.omnicare.pariso.tech');
      expect(adresseDeLEspace('pro', lieu(depuis))).toBe('https://pro-test.omnicare.pariso.tech');
      expect(adresseDeLEspace('admin', lieu(depuis))).toBe('https://admin-test.omnicare.pariso.tech');
    }
  });

  it('sur un poste de developpement', () => {
    expect(adresseDeLEspace('pro', lieu('localhost', '4500', 'http:'))).toBe('http://localhost:4400');
    expect(adresseDeLEspace('front', lieu('192.168.1.20', '4400', 'http:'))).toBe('http://192.168.1.20:4500');
  });
});

describe("le renvoi d'une ancienne adresse", () => {
  it('mene a la meme page dans l espace professionnel', () => {
    const assign = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: DOCUMENT, useValue: { location: { ...lieu('omnicare.pariso.tech'), assign } } }],
    });
    const r = TestBed.runInInjectionContext(() => versEspaceProGuard({} as never, { url: '/medecin/agenda?jour=2026-11-23' } as never));
    expect(r).toBe(false);
    expect(assign).toHaveBeenCalledWith('https://pro.omnicare.pariso.tech/medecin/agenda?jour=2026-11-23');
  });
});

describe('la connexion au front-office', () => {
  function monterSeul() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ESPACE_APPLICATION, useValue: 'front' },
        { provide: AuthService, useValue: { userRole: signal(null), isAuthenticated: signal(false), currentUser: signal(null), doitChangerMotDePasse: signal(false), logout: vi.fn() } },
        { provide: ToastrService, useValue: { error: vi.fn(), warning: vi.fn() } },
        { provide: I18nService, useClass: I18nMaquette },
      ],
    });
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    return { c: fixture.componentInstance };
  }

  function monter(role: string) {
    const toastr = { error: vi.fn(), warning: vi.fn() };
    const auth = { userRole: signal(role), isAuthenticated: signal(true), currentUser: signal({ role }), doitChangerMotDePasse: signal(false), logout: vi.fn() };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ESPACE_APPLICATION, useValue: 'front' },
        { provide: AuthService, useValue: auth },
        { provide: ToastrService, useValue: toastr },
        { provide: I18nService, useClass: I18nMaquette },
      ],
    });
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const c = fixture.componentInstance as unknown as { redirectAfterLogin(r: string): void };
    c.redirectAfterLogin(role);
    return { toastr, auth, el: fixture.nativeElement as HTMLElement };
  }

  // Personne n'apprend ou est la bonne porte : un attaquant qui essaie un
  // compte de professionnel ici n'en saurait pas plus qu'avec un mot de passe faux.
  it("un professionnel n'apprend pas l'adresse de son espace : le message general", () => {
    const { toastr, auth } = monter('PHARMACIEN');
    expect(toastr.error.mock.calls[0][0]).toBe('AUTH.LOGIN.ERR_HORS_ESPACE');
    expect(auth.logout).toHaveBeenCalled();
  });

  it("un administrateur non plus : le message general", () => {
    const { toastr } = monter('SUPER_ADMIN');
    expect(toastr.error.mock.calls[0][0]).toBe('AUTH.LOGIN.ERR_HORS_ESPACE');
  });

  it("le refus du serveur (HORS_ESPACE) ne donne aucune adresse", () => {
    const { c } = monterSeul();
    const message = (corps: object) => (c as unknown as { messageErreur(e: unknown, d: string): string }).messageErreur({ status: 403, error: corps }, 'X');
    expect(message({ code: 'HORS_ESPACE', espace: 'pro' })).toBe('AUTH.LOGIN.ERR_HORS_ESPACE');
    expect(message({ code: 'HORS_ESPACE' })).toBe('AUTH.LOGIN.ERR_HORS_ESPACE');
    expect(message({ error: 'Identifiants invalides' })).toBe('Identifiants invalides');
  });

  it("l'inscription des patients est proposee", () => {
    expect(monter('PATIENT').el.querySelector('a[href="/auth/register"]')).not.toBeNull();
  });
});
