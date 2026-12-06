// Securite S1d : reinitialiser le code d'application d'un compte du
// back-office (telephone perdu). Super admin seul, avec un motif.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';
import type { CompteView, Role } from '@baobaoheath/shared-types';

import { ComptesComponent } from './comptes.component';
import { AdminService } from '../../../core/services/admin.service';
import { AuthService } from '../../../core/services/auth.service';

const BASE = {
  telephone: '620000001', estActif: true, structure: null, derniereConnexion: null, suspension: null,
  fermeSansMotif: false, soumisOrdre: false, numeroOrdre: null, ordreVerifieLe: null, suppression: null,
};
const ADMIN_ACTIF = { ...BASE, id: 'adm-1', prenom: 'Mamadou', nom: 'Sow', email: 'm@exemple.test', role: 'ADMIN_NATIONAL', codeApplicationActif: true } as CompteView;
const ADMIN_SANS = { ...BASE, id: 'adm-2', prenom: 'Fanta', nom: 'Camara', email: 'f@exemple.test', role: 'ADMIN_REGIONAL', codeApplicationActif: false } as CompteView;
const MEDECIN = { ...BASE, id: 'med-1', prenom: 'Awa', nom: 'Bah', email: 'a@exemple.test', role: 'MEDECIN', codeApplicationActif: null } as CompteView;
const MOTIF = 'Téléphone perdu, signalé par appel';

function monter(role: Role = 'SUPER_ADMIN') {
  const appels: [string, string][] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ComptesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AuthService, useValue: { userRole: signal(role), currentUser: signal({ id: 'u-admin', role }) } },
      {
        provide: AdminService,
        useValue: {
          rechercherComptes: () => of({ success: true, data: { comptes: [ADMIN_ACTIF, ADMIN_SANS, MEDECIN], total: 3, page: 1, limit: 50 } }),
          reinitialiserCodeApplication: (id: string, motif: string) => { appels.push([id, motif]); return of({ success: true }); },
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(ComptesComponent);
  fixture.detectChanges();
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c: fixture.componentInstance, appels, rendre };
}

describe('comptes : reinitialiser le code d application', () => {
  it('le bouton n apparait que pour un code en place, et pour le super admin', () => {
    const { rendre } = monter('SUPER_ADMIN');
    expect(rendre().querySelectorAll('.comptes-table__code-app')).toHaveLength(1);
    const national = monter('ADMIN_NATIONAL');
    expect(national.rendre().querySelectorAll('.comptes-table__code-app')).toHaveLength(0);
  });

  it('ne part qu avec un motif, puis recharge et le dit', () => {
    const { c, appels, rendre } = monter();
    c.demanderReinitialisationCode(ADMIN_ACTIF);
    expect(rendre().textContent).toContain('Mamadou Sow');
    c.motifCode.set('court');
    expect(c.peutReinitialiserCode()).toBe(false);
    c.motifCode.set(MOTIF);
    expect(c.peutReinitialiserCode()).toBe(true);

    c.confirmerReinitialisationCode();

    expect(appels).toEqual([['adm-1', MOTIF]]);
    expect(c.aReinitialiserCode()).toBeNull();
    expect(c.succes()).toContain('Mamadou Sow');
  });
});
