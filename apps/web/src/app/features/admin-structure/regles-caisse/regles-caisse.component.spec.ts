// Les regles de caisse, sur leur page (lot A, 2026-12-15).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';

import { ReglesCaisseComponent } from './regles-caisse.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { PermissionsService } from '../../../core/services/permissions.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter(lecture: 'ok' | 'echec' = 'ok', type: string | null = 'CLINIQUE') {
  const permissions = { typeStructure: signal(type), charger: vi.fn() };
  const api = {
    get: vi.fn(() => lecture === 'ok'
      ? of({ success: true, data: { paiementAvantConsultation: true, modesAcceptes: ['ESPECES', 'ORANGE_MONEY'], plafondRemisePourcent: 5, cautionHospitalisationGnf: 200000 } })
      : throwError(() => ({ status: 500 }))),
    put: vi.fn((_url: string, dto: unknown) => of({ success: true, data: dto })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ReglesCaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: PermissionsService, useValue: permissions },
    ],
  });
  const fixture = TestBed.createComponent(ReglesCaisseComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api, toastr };
}

describe('les regles de caisse', () => {
  it('lit les regles enregistrees et les montre', () => {
    const { c, el, fixture, api } = monter();
    fixture.detectChanges();
    expect(api.get).toHaveBeenCalledWith('/admin-structure/regles-caisse');
    expect(c.modesAcceptes()).toEqual(['ESPECES', 'ORANGE_MONEY']);
    expect(c.plafondRemise()).toBe(5);
    expect(c.caution()).toBe(200000);
    expect((el.querySelector('[data-mode="MTN_MOMO"]') as HTMLInputElement).checked).toBe(false);
    expect(el.querySelector('[data-role="regles-caisse"]')).not.toBeNull();
  });

  it('enregistre les regles ; jamais sans mode de paiement', () => {
    const { c, api } = monter();
    c.paiementAvant.set(false);
    c.basculerMode('MTN_MOMO', true);
    c.basculerMode('ORANGE_MONEY', false);
    c.plafondRemise.set(10);
    c.caution.set(500000);
    c.enregistrerRegles();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/regles-caisse', {
      paiementAvantConsultation: false, modesAcceptes: ['ESPECES', 'MTN_MOMO'], plafondRemisePourcent: 10, cautionHospitalisationGnf: 500000,
    });
    // Lot 7c : une caution negative ou a virgule ne s'enregistre pas.
    c.caution.set(-1);
    expect(c.reglesValides()).toBe(false);
    c.caution.set(0);
    c.basculerMode('ESPECES', false);
    c.basculerMode('MTN_MOMO', false);
    expect(c.reglesValides()).toBe(false);
  });

  it('une remise au-dela de 100 % ne s enregistre pas', () => {
    const { c, api } = monter();
    c.plafondRemise.set(101);
    c.enregistrerRegles();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('une clinique : avant ou apres la consultation, et la caution', () => {
    const { el } = monter();
    expect(el.textContent).toContain('ADMIN_STRUCTURE.TARIFS.AVANT_AIDE');
    expect(el.textContent).not.toContain('ADMIN_STRUCTURE.TARIFS.AVANT_LABO');
    expect(el.querySelector('[data-role="caution"]')).not.toBeNull();
  });

  it('un laboratoire : avant ou apres le prelevement, sans caution', () => {
    const { el } = monter('ok', 'LABORATOIRE');
    expect(el.textContent).toContain('ADMIN_STRUCTURE.TARIFS.AVANT_LABO_AIDE');
    expect(el.textContent).toContain('ADMIN_STRUCTURE.TARIFS.APRES_LABO_AIDE');
    expect(el.textContent).not.toContain('ADMIN_STRUCTURE.TARIFS.AVANT_AIDE');
    expect(el.querySelector('[data-role="caution"]')).toBeNull();
  });

  it('une lecture en echec le dit', () => {
    const { toastr } = monter('echec');
    expect(toastr.error).toHaveBeenCalledWith('COMMON.ERROR_GENERIC');
  });
});
