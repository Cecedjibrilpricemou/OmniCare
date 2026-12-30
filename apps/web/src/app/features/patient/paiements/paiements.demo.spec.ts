// Les paiements en mode demo (2026-12-30) : l'API rend une facture deja
// payee ; le patient lit « paiement effectue », sans page ni attente.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';
import type { ADeReglerView } from '@baobaoheath/shared-types';

import { PatientPaiementsComponent } from './paiements.component';
import { PaiementService } from '../../../core/services/paiement.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';

const DU = { idConsultation: 'c-1', montantGnf: 50000, facture: null } as unknown as ADeReglerView;

function monter(statut: string, urlPaiement: string | null) {
  const toastr = { error: vi.fn(), info: vi.fn(), success: vi.fn() };
  const ouvrirPaiement = vi.fn(() => of({ success: true, data: { id: 'f-1', statut, urlPaiement } }));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PatientPaiementsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useValue: { lang: signal('fr'), t: (key: string) => key } },
      { provide: AuthService, useValue: { currentUser: signal({ telephone: '660000001' }) } },
      {
        provide: PaiementService,
        useValue: {
          aRegler: () => of({ success: true, data: [DU] }),
          getHistorique: () => of({ success: true, data: [], meta: { total: 0 } }),
          urlRecu: (id: string) => `/recu/${id}`,
          ouvrirPaiement,
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(PatientPaiementsComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, toastr, ouvrirPaiement };
}

describe('patient : paiement d une consultation en mode demo', () => {
  afterEach(() => vi.restoreAllMocks());

  it('facture deja payee : « paiement effectue », aucune page ouverte', () => {
    const ouvrir = vi.spyOn(window, 'open').mockReturnValue(null);
    const { c, toastr } = monter('PAYEE', null);
    c.ouvrirChoix(DU);
    c.payer();
    expect(toastr.success).toHaveBeenCalledWith('PATIENT.PAIEMENTS.PAIEMENT_EFFECTUE');
    expect(toastr.info).not.toHaveBeenCalled();
    expect(ouvrir).not.toHaveBeenCalled();
  });

  it('hors demo, la demande part sur le telephone comme avant', () => {
    const { c, toastr } = monter('EN_ATTENTE', null);
    c.ouvrirChoix(DU);
    c.payer();
    expect(toastr.success).not.toHaveBeenCalled();
    expect(toastr.info).toHaveBeenCalled();
  });
});
