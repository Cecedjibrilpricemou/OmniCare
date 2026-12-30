// Les paiements en mode demo (2026-12-30) : la commande revient deja payee ;
// le patient lit « paiement effectue », pas « confirmez sur votre telephone ».
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { CommandeView } from '@baobaoheath/shared-types';

import { PatientCommandesComponent } from './commandes.component';
import { PatientService } from '../../../core/services/patient.service';
import { CourseService } from '../../../core/services/course.service';
import { AuthService } from '../../../core/services/auth.service';

const A_PAYER = {
  id: 'cmd-1', statut: 'A_PAYER', creeLe: '2026-12-30T08:00:00.000Z', numeroOrdonnance: 'OR-1',
  patient: { id: 'p', prenom: 'Fanta', nom: 'Camara' }, pharmacie: { id: 'ph-1', nom: 'Pharmacie', quartier: 'Kipe' },
  lignes: [], reponses: [], propositionPartielle: null, montantTotalGnf: 45000, modeRemise: 'RETRAIT',
} as unknown as CommandeView;

function monter(statut: string) {
  const toastr = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PatientCommandesComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PatientService,
        useValue: {
          mesCommandes: () => of({ success: true, data: [A_PAYER] }),
          payerCommande: vi.fn(() => of({ success: true, data: { id: 'f-1', statut, urlPaiement: null } })),
        },
      },
      { provide: CourseService, useValue: { offresCommande: () => of({ success: true, data: [] }) } },
      { provide: AuthService, useValue: { currentUser: signal({ telephone: '660000001' }) } },
      { provide: ToastrService, useValue: toastr },
    ],
  });
  const fixture = TestBed.createComponent(PatientCommandesComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, toastr };
}

describe('patient : payer une commande en mode demo', () => {
  it('deja payee : « paiement effectue »', () => {
    const { c, toastr } = monter('PAYEE');
    c.ouvrirPaiement(A_PAYER);
    c.payer();
    expect(toastr.success).toHaveBeenCalledWith(expect.stringMatching(/Paiement effectu|Payment completed/));
    expect(toastr.info).not.toHaveBeenCalled();
  });

  it('hors demo, la demande part sur le telephone comme avant', () => {
    const { c, toastr } = monter('EN_ATTENTE');
    c.ouvrirPaiement(A_PAYER);
    c.payer();
    expect(toastr.success).not.toHaveBeenCalled();
    expect(toastr.info).toHaveBeenCalled();
  });
});
