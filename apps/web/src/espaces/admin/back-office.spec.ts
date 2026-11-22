// Le back-office (V2, docs/V2-TROIS-ESPACES.md).
//
// Ce que ce fichier tient :
//   - seuls les trois roles d'administration entrent ; le directeur
//     d'etablissement n'entre pas (il est de l'espace professionnel) ;
//   - un compte d'un autre espace est deconnecte avec un message, au lieu de
//     tourner entre les pages ;
//   - la connexion refuse un compte hors de l'espace, et n'offre pas
//     l'inscription des patients ;
//   - la V1 garde son comportement : tous les roles, inscription comprise ;
//   - aucune page publique ni inscription dans les routes du back-office.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree, type Route } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import { ESPACE_DU_ROLE, rolesDeLEspace } from '@baobaoheath/shared-types';

import { ROUTES_BACK_OFFICE } from './routes';
import { espaceGuard } from '../../app/core/guards/espace.guard';
import { roleGuard } from '../../app/core/guards/role.guard';
import { ESPACE_APPLICATION, inscriptionOuverte, roleDansLEspace } from '../../app/core/espace/espace-application';
import { AuthService } from '../../app/core/services/auth.service';
import { I18nService } from '../../app/shared/services/i18n.service';
import { LoginComponent } from '../../app/features/auth/login/login.component';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function maquetteAuth(role: string | null) {
  return {
    userRole: signal(role),
    isAuthenticated: signal(!!role),
    currentUser: signal(role ? { role } : null),
    doitChangerMotDePasse: signal(false),
    logout: vi.fn(),
  };
}

function preparer(espace: 'admin' | 'v1', role: string | null) {
  const auth = maquetteAuth(role);
  const toastr = { error: vi.fn(), warning: vi.fn(), success: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ESPACE_APPLICATION, useValue: espace },
      { provide: AuthService, useValue: auth },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  return { auth, toastr };
}

describe('le back-office : qui entre', () => {
  it('seuls les trois roles d administration', () => {
    expect(rolesDeLEspace('admin')).toEqual(['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN']);
    expect(ESPACE_DU_ROLE.ADMIN_STRUCTURE).toBe('pro');
    expect(roleDansLEspace('admin', 'ADMIN_STRUCTURE')).toBe(false);
    expect(roleDansLEspace('admin', 'SUPER_ADMIN')).toBe(true);
    expect(roleDansLEspace('admin', null)).toBe(false);
  });

  it('la V1 garde son comportement : tous les roles, inscription comprise', () => {
    for (const role of Object.keys(ESPACE_DU_ROLE)) expect(roleDansLEspace('v1', role)).toBe(true);
    expect(inscriptionOuverte('v1')).toBe(true);
    expect(inscriptionOuverte('front')).toBe(true);
    expect(inscriptionOuverte('admin')).toBe(false);
    expect(inscriptionOuverte('pro')).toBe(false);
  });

  it("la route de l'administration passe par la garde d'espace avant la garde de role", () => {
    const admin = ROUTES_BACK_OFFICE.find((r) => r.path === 'admin')!;
    const gardes = admin.canActivate!;
    expect(gardes.indexOf(espaceGuard)).toBeGreaterThanOrEqual(0);
    expect(gardes.indexOf(espaceGuard)).toBeLessThan(gardes.indexOf(roleGuard));
    expect(admin.data!['roles']).toEqual(['ADMIN_REGIONAL', 'ADMIN_NATIONAL', 'SUPER_ADMIN']);
  });

  it("ni page publique ni inscription : la connexion et l'administration seulement", () => {
    const chemins = (routes: Route[], prefixe = ''): string[] =>
      routes.flatMap((r) => [prefixe + (r.path ?? ''), ...chemins(r.children ?? [], prefixe + (r.path ?? '') + '/')]);
    const tous = chemins(ROUTES_BACK_OFFICE);
    expect(tous).not.toContain('auth/register');
    expect(tous.filter((c) => /^(patient|medecin|pharmacien|hopital|recherche|demande-agrement|devenir-livreur)/.test(c))).toEqual([]);
  });
});

describe("la garde d'espace", () => {
  it('laisse entrer un administrateur', () => {
    const { auth } = preparer('admin', 'SUPER_ADMIN');
    expect(TestBed.runInInjectionContext(() => espaceGuard({} as never, {} as never))).toBe(true);
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it("deconnecte un compte d'un autre espace, avec un message, vers la connexion", () => {
    const { auth, toastr } = preparer('admin', 'PHARMACIEN');
    const r = TestBed.runInInjectionContext(() => espaceGuard({} as never, {} as never));
    expect(auth.logout).toHaveBeenCalled();
    expect(toastr.error.mock.calls[0][0]).toBe('AUTH.LOGIN.ERR_HORS_ESPACE');
    expect(r instanceof UrlTree && TestBed.inject(Router).serializeUrl(r)).toBe('/auth/login');
  });
});

describe('la connexion dans le back-office', () => {
  function monter(espace: 'admin' | 'v1', role: string) {
    const { auth, toastr } = preparer(espace, role);
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    return { c: fixture.componentInstance as unknown as { redirectAfterLogin(r: string): void; inscription: boolean; requiresOtp: { set(v: boolean): void; (): boolean } }, el: fixture.nativeElement as HTMLElement, auth, toastr, navigate };
  }

  it("refuse un compte hors de l'espace, sans le laisser entrer", () => {
    const { c, auth, toastr, navigate } = monter('admin', 'PATIENT');
    c.requiresOtp.set(true);
    c.redirectAfterLogin('PATIENT');
    // Retour a la saisie de l'identifiant : le code deja utilise ne sert plus.
    expect(c.requiresOtp()).toBe(false);
    expect(toastr.error.mock.calls[0][0]).toBe('AUTH.LOGIN.ERR_HORS_ESPACE');
    expect(auth.logout).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("envoie l'administrateur a son tableau de bord", () => {
    const { c, navigate } = monter('admin', 'SUPER_ADMIN');
    c.redirectAfterLogin('SUPER_ADMIN');
    expect(navigate).toHaveBeenCalledWith(['/admin/analytics']);
  });

  it("n'offre pas l'inscription des patients ; la V1 l'offre toujours", () => {
    expect(monter('admin', 'SUPER_ADMIN').el.querySelector('a[href="/auth/register"]')).toBeNull();
    expect(monter('v1', 'SUPER_ADMIN').el.querySelector('a[href="/auth/register"]')).not.toBeNull();
  });
});
