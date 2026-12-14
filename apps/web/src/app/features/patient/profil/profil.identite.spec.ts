// 2026-12-06 : tant que la date et le sexe sont ceux poses par defaut, le
// profil ne les montre pas comme vrais et propose de les completer ; une fois
// completes, le dossier est recharge.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ToastrService } from 'ngx-toastr';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { ProfilComponent } from './profil.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { PatientService } from '../../../core/services/patient.service';
import type { Patient } from '../../../core/models/patient.model';

function monter(profil: Partial<Patient>) {
  const getMe = vi.fn(() => of({ success: true, data: { id: 'p1', ...profil } }));
  TestBed.configureTestingModule({
    imports: [ProfilComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ToastrService, useValue: { error: () => undefined, success: () => undefined } },
      { provide: ApiService, useValue: { get: () => of({ success: true, data: [] }) } },
      { provide: AuthService, useValue: { currentUser: signal(null) } },
      { provide: PatientService, useValue: { getMe } },
    ],
  });
  TestBed.overrideComponent(ProfilComponent, { set: { template: '' } });
  const fixture = TestBed.createComponent(ProfilComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, getMe };
}

describe('profil patient : identite a completer', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('repere un compte dont la date et le sexe ont ete poses par defaut', () => {
    expect(monter({ identiteACompleter: true }).c.identiteACompleter()).toBe(true);
    TestBed.resetTestingModule();
    expect(monter({ identiteACompleter: false }).c.identiteACompleter()).toBe(false);
  });

  it('recharge le dossier une fois l identite completee', () => {
    const { c, getMe } = monter({ identiteACompleter: true });
    c.identiteCompletee();
    expect(getMe).toHaveBeenCalledTimes(2);
  });
});
