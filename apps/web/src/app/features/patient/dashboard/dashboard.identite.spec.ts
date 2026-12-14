// 2026-12-06 : un compte cree avant la correction porte une date et un sexe
// poses par defaut. Le tableau de bord le dit et mene au profil.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ToastrService } from 'ngx-toastr';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { DashboardComponent } from './dashboard.component';
import { AuthService } from '../../../core/services/auth.service';
import { PatientService } from '../../../core/services/patient.service';
import { VaccinationService } from '../../../core/services/vaccination.service';
import { PaiementService } from '../../../core/services/paiement.service';
import { ConsultationService } from '../../../core/services/consultation.service';

function monter(identiteACompleter: boolean) {
  TestBed.configureTestingModule({
    imports: [DashboardComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ToastrService, useValue: { error: () => undefined, success: () => undefined } },
      provideRouter([]),
      { provide: AuthService, useValue: { currentUser: signal({ prenom: 'Fanta', nom: 'Camara' }) } },
      {
        provide: PatientService,
        useValue: {
          getMe: () => of({ success: true, data: { id: 'p1', identiteACompleter } }),
          getMyConsultations: () => of({ success: true, data: [], meta: { total: 0 } }),
        },
      },
      { provide: VaccinationService, useValue: { getMyVaccinations: () => of({ success: true, data: [] }) } },
      { provide: PaiementService, useValue: { getHistorique: () => of({ success: true, data: [] }) } },
      { provide: ConsultationService, useValue: { urlCompteRendu: () => '' } },
    ],
  });
  const fixture = TestBed.createComponent(DashboardComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('patient : bandeau « completez votre identite »', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('s affiche tant que l identite est a completer, avec un lien vers le profil', () => {
    const el = monter(true);
    const bandeau = el.querySelector('[data-role="bandeau-identite"]');
    expect(bandeau).not.toBeNull();
    expect(bandeau!.querySelector('a')!.getAttribute('href')).toBe('/patient/profil#completer-identite');
  });

  it('disparait une fois completee', () => {
    expect(monter(false).querySelector('[data-role="bandeau-identite"]')).toBeNull();
  });
});
