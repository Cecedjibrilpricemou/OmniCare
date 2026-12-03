// La garde des pages de gestion deleguees (lot M-b, 2026-12-05).
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { firstValueFrom, isObservable, of } from 'rxjs';
import { vi } from 'vitest';

import { delegationGuard } from './delegation.guard';
import { AuthService } from '../services/auth.service';
import { PermissionsService } from '../services/permissions.service';

function lancer(role: string, permissions: string[] | null) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: AuthService, useValue: { userRole: () => role } },
      { provide: PermissionsService, useValue: { lire: vi.fn(() => of({ metier: null, permissions, idServices: null })) } },
    ],
  });
  const route = { data: { delegation: 'GESTION_FINANCES' } } as unknown as ActivatedRouteSnapshot;
  return TestBed.runInInjectionContext(() => delegationGuard(route, {} as RouterStateSnapshot));
}

async function issue(r: ReturnType<typeof lancer>) {
  return isObservable(r) ? firstValueFrom(r) : r;
}

describe('la garde des delegations', () => {
  it('l administrateur passe', async () => {
    expect(await issue(lancer('ADMIN_STRUCTURE', null))).toBe(true);
  });

  it('un caissier qui a recu la delegation passe', async () => {
    expect(await issue(lancer('CAISSIER', ['CAISSE_ENCAISSER', 'GESTION_FINANCES']))).toBe(true);
  });

  it('sans la delegation, ou sans metier : renvoye a son accueil', async () => {
    const sans = await issue(lancer('CAISSIER', ['CAISSE_ENCAISSER']));
    expect(sans).toBeInstanceOf(UrlTree);
    expect(TestBed.inject(Router).serializeUrl(sans as UrlTree)).not.toContain('finances');
    expect(await issue(lancer('AGENT_ACCUEIL', null))).toBeInstanceOf(UrlTree);
  });
});
