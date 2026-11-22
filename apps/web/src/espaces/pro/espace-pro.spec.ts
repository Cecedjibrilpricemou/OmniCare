// L'espace professionnel (V2, docs/V2-TROIS-ESPACES.md).
//
// Ce que ce fichier tient :
//   - ses routes ouvrent exactement les roles de l'espace professionnel,
//     ni patient ni administration de la plateforme ;
//   - chaque espace de metier passe par la garde d'espace avant la garde de
//     role ;
//   - aucune page publique, aucune inscription, aucun ecran de patient ni
//     d'administration ;
//   - la racine mene a la page d'arrivee du compte, ou a la connexion ;
//   - la connexion refuse un patient et un administrateur de la plateforme.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree, type Route } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import { rolesDeLEspace } from '@baobaoheath/shared-types';

import { ROUTES_ESPACE_PRO } from './routes';
import { espaceGuard } from '../../app/core/guards/espace.guard';
import { roleGuard } from '../../app/core/guards/role.guard';
import { versAccueilGuard } from '../../app/core/guards/vers-accueil.guard';
import { ESPACE_APPLICATION, inscriptionOuverte, roleDansLEspace } from '../../app/core/espace/espace-application';
import { AuthService } from '../../app/core/services/auth.service';
import { I18nService } from '../../app/shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function preparer(role: string | null) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ESPACE_APPLICATION, useValue: 'pro' },
      {
        provide: AuthService,
        useValue: { userRole: signal(role), isAuthenticated: signal(!!role), currentUser: signal(role ? { role } : null), logout: vi.fn() },
      },
      { provide: ToastrService, useValue: { error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
}

const routesDeMetier = ROUTES_ESPACE_PRO.filter((r) => Array.isArray(r.data?.['roles']));

describe("l'espace professionnel : qui entre", () => {
  it("ses routes ouvrent exactement les roles de l'espace professionnel", () => {
    const ouverts = new Set(routesDeMetier.flatMap((r) => r.data!['roles'] as string[]));
    expect([...ouverts].sort()).toEqual([...rolesDeLEspace('pro')].sort());
    expect(ouverts.has('PATIENT')).toBe(false);
    expect(ouverts.has('SUPER_ADMIN')).toBe(false);
  });

  it("chaque espace de metier passe par la garde d'espace avant la garde de role", () => {
    for (const r of routesDeMetier) {
      const gardes = r.canActivate!;
      expect(gardes.indexOf(espaceGuard), r.path).toBeGreaterThanOrEqual(0);
      expect(gardes.indexOf(espaceGuard), r.path).toBeLessThan(gardes.indexOf(roleGuard));
    }
  });

  it('ni page publique, ni inscription, ni patient, ni administration', () => {
    const chemins = (routes: Route[], prefixe = ''): string[] =>
      routes.flatMap((r) => [prefixe + (r.path ?? ''), ...chemins(r.children ?? [], prefixe + (r.path ?? '') + '/')]);
    const tous = chemins(ROUTES_ESPACE_PRO);
    expect(tous).not.toContain('auth/register');
    expect(tous.filter((c) => /^(patient|admin(\/|$)|recherche|demande-agrement|devenir-livreur|pharmacie\/)/.test(c))).toEqual([]);
    expect(inscriptionOuverte('pro')).toBe(false);
  });

  it('la connexion refuse un patient et un administrateur de la plateforme', () => {
    expect(roleDansLEspace('pro', 'PATIENT')).toBe(false);
    expect(roleDansLEspace('pro', 'SUPER_ADMIN')).toBe(false);
    expect(roleDansLEspace('pro', 'ADMIN_STRUCTURE')).toBe(true);
    expect(roleDansLEspace('pro', 'LIVREUR')).toBe(true);
  });
});

describe("la racine de l'espace", () => {
  const ouvrir = () => {
    const r = TestBed.runInInjectionContext(() => versAccueilGuard({} as never, {} as never)) as UrlTree;
    return TestBed.inject(Router).serializeUrl(r);
  };

  it('sans compte connecte : la connexion', () => {
    preparer(null);
    expect(ouvrir()).toBe('/auth/login');
  });

  it("connecte : la page d'arrivee de son role", () => {
    preparer('PHARMACIEN');
    expect(ouvrir()).toBe('/pharmacien/tableau-de-bord');
    preparer('MEDECIN');
    expect(ouvrir()).toBe('/medecin/dashboard');
  });

  it('la racine et les adresses inconnues y passent', () => {
    expect(ROUTES_ESPACE_PRO[0]!.canActivate).toEqual([versAccueilGuard]);
    expect(ROUTES_ESPACE_PRO.at(-1)!.path).toBe('**');
    expect(ROUTES_ESPACE_PRO.at(-1)!.canActivate).toEqual([versAccueilGuard]);
  });
});
