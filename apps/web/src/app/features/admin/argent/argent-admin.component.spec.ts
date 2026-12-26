// R1 / R2 : la commission et les releves, cote super admin.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { CommissionsView, ReleveAdminView } from '@baobaoheath/shared-types';

import { ArgentAdminComponent, moisPrecedent, versBp } from './argent-admin.component';
import { ArgentService } from '../../../core/services/argent.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const COMMISSIONS: CommissionsView = {
  taux: [{ typeStructure: 'PHARMACIE', tauxBp: 250 }],
  exceptions: [],
  historique: [],
};
const RELEVE: ReleveAdminView = {
  idStructure: 's-1', nomStructure: 'Pharmacie du Port', typeStructure: 'PHARMACIE',
  aReverserGnf: 97_500, compteRenseigne: true, arrete: false,
};

function monter() {
  const service = {
    commissions: vi.fn(() => of({ success: true, data: COMMISSIONS })),
    fixerCommission: vi.fn(() => of({ success: true, data: COMMISSIONS })),
    relevesDuMois: vi.fn(() => of({ success: true, data: [RELEVE] })),
    releveAdmin: vi.fn(() => of({ success: true, data: null })),
    arreterMois: vi.fn(() => of({ success: true, data: { arretes: 1 } })),
    ajouterRegularisation: vi.fn(() => of({ success: true, data: null })),
  };
  const toastr = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    imports: [ArgentAdminComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ArgentService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ArgentAdminComponent);
  fixture.detectChanges();
  return { fixture, comp: fixture.componentInstance, service, toastr, el: fixture.nativeElement as HTMLElement };
}

describe('ArgentAdminComponent', () => {
  it('versBp convertit un pourcentage en points de base et refuse le hors borne', () => {
    expect(versBp('2,5')).toBe(250);
    expect(versBp(0)).toBe(0);
    expect(versBp('51')).toBeNull();
    expect(versBp('abc')).toBeNull();
    expect(versBp('-1')).toBeNull();
  });

  it('moisPrecedent passe d\'annee en janvier', () => {
    expect(moisPrecedent(new Date(Date.UTC(2027, 0, 10)))).toBe('2026-12');
    expect(moisPrecedent(new Date(Date.UTC(2026, 11, 26)))).toBe('2026-11');
  });

  it('charge les taux et les releves du mois', () => {
    const { service, el } = monter();
    expect(service.commissions).toHaveBeenCalled();
    expect(service.relevesDuMois).toHaveBeenCalled();
    expect(el.textContent).toContain('Pharmacie du Port');
  });

  it('refuse un taux invalide sans appel', () => {
    const { comp, service, toastr } = monter();
    comp.saisir('PHARMACIE', '80');
    comp.fixerType('PHARMACIE');
    expect(service.fixerCommission).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalledWith('ARGENT.TAUX_INVALIDE');
  });

  it('envoie un taux par type en points de base', () => {
    const { comp, service } = monter();
    comp.saisir('PHARMACIE', '3');
    comp.fixerType('PHARMACIE');
    expect(service.fixerCommission).toHaveBeenCalledWith({ typeStructure: 'PHARMACIE', tauxBp: 300 });
  });

  it('une exception demande un motif', () => {
    const { comp, service, toastr } = monter();
    comp.champException('idStructure', 's-1');
    comp.champException('pourcent', '1');
    comp.fixerException();
    expect(service.fixerCommission).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalledWith('ARGENT.EXCEPTION_INCOMPLETE');
    comp.champException('motif', 'partenaire de lancement');
    comp.fixerException();
    expect(service.fixerCommission).toHaveBeenCalledWith({ idStructure: 's-1', tauxBp: 100, motif: 'partenaire de lancement' });
  });
});
