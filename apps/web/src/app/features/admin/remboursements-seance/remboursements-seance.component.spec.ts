// Les remboursements des consultations en ligne (lot T6), côté administration
// de la plateforme.
//
// Ce que ce fichier tient :
//   - la page s'ouvre sur les remboursements à faire ;
//   - on voit le montant, le numéro qui a payé et la référence du paiement ;
//   - marquer fait exige la référence Chap Chap Pay ;
//   - l'onglet « Faits » relit la liste.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { RemboursementSeanceView } from '@baobaoheath/shared-types';

import { RemboursementsSeanceComponent } from './remboursements-seance.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const remboursement = (o: Partial<RemboursementSeanceView> = {}): RemboursementSeanceView => ({
  id: 'rs-1', numero: 'RS-2026-000001', creeLe: '2026-12-12T10:00:00Z', payeGnf: 150000, pourcentage: 100, montantGnf: 150000,
  raison: 'ANNULATION_PATIENT', statut: 'A_FAIRE', referencePaiement: 'CCP-REF-1', numeroPayeur: '620000001',
  rembourseLe: null, referenceRemboursement: null,
  patient: { prenom: 'Aissatou', nom: 'Bah', telephone: '620000001' }, structure: { id: 's', nom: 'Clinique A' },
  ...o,
});

function monter(liste: RemboursementSeanceView[]) {
  const service = {
    remboursementsSeance: vi.fn(() => of({ success: true, data: liste })),
    marquerRemboursementFait: vi.fn(() => of({ success: true, data: remboursement({ statut: 'REMBOURSE' }) })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RemboursementsSeanceComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(RemboursementsSeanceComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service };
}

describe('les remboursements des séances (administration de la plateforme)', () => {
  it('s’ouvre sur les remboursements à faire, avec montant, numéro et référence', () => {
    const { el, service } = monter([remboursement()]);
    expect(service.remboursementsSeance).toHaveBeenCalledWith('A_FAIRE');
    expect(el.querySelector('[data-role="montant"]')!.textContent).toContain('150');
    expect(el.querySelector('[data-role="numero-payeur"]')!.textContent).toContain('620000001');
    expect(el.textContent).toContain('CCP-REF-1');
    expect(el.textContent).toContain('ADMIN.REMB_SEANCE.RAISON_ANNULATION_PATIENT');
  });

  it('liste vide : le dit', () => {
    const { el } = monter([]);
    expect(el.querySelector('[data-role="vide"]')).not.toBeNull();
  });

  it('marquer fait exige la référence Chap Chap Pay', () => {
    const { c, service } = monter([remboursement()]);
    const r = remboursement();
    c.ouvrir(r);
    c.reference = 'ab';
    c.marquerFait(r);
    expect(service.marquerRemboursementFait).not.toHaveBeenCalled();
    c.reference = '  CCP-RMB-9 ';
    c.marquerFait(r);
    expect(service.marquerRemboursementFait).toHaveBeenCalledWith('rs-1', 'CCP-RMB-9');
    expect(c.liste()).toEqual([]);
  });

  it('l’onglet « Faits » relit la liste', () => {
    const { el, service, fixture } = monter([]);
    el.querySelector<HTMLButtonElement>('[data-onglet="REMBOURSE"]')!.click();
    fixture.detectChanges();
    expect(service.remboursementsSeance).toHaveBeenLastCalledWith('REMBOURSE');
  });
});
