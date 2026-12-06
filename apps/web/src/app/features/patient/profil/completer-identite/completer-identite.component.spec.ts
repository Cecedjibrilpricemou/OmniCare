// 2026-12-06 : le patient complete une fois sa date de naissance et son sexe.
// Ce qui compte : une date future ou absente ne part pas, le sexe est exige,
// l'envoi part sur la bonne route et previent le profil.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';
import type { CompleterIdentiteDto } from '@baobaoheath/shared-types';

import { CompleterIdentiteComponent } from './completer-identite.component';
import { PatientService } from '../../../../core/services/patient.service';
import { I18nService } from '../../../../shared/services/i18n.service';

function monter() {
  const envois: CompleterIdentiteDto[] = [];
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    imports: [CompleterIdentiteComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PatientService,
        useValue: { completerIdentite: (dto: CompleterIdentiteDto) => { envois.push(dto); return of({ success: true, data: {} }); } },
      },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useValue: { t: (cle: string) => cle, lang: signal('fr') } },
    ],
  });
  const fixture = TestBed.createComponent(CompleterIdentiteComponent);
  fixture.detectChanges();
  const complete = vi.fn();
  fixture.componentInstance.complete.subscribe(complete);
  return { c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, envois, toastr, complete };
}

describe('completer son identite (patient)', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('montre la date, le sexe et le bouton', () => {
    const { el } = monter();
    expect(el.querySelector('[data-role="date"]')).not.toBeNull();
    expect(el.querySelector('[data-role="sexe"]')).not.toBeNull();
    expect(el.querySelector('[data-action="completer"]')).not.toBeNull();
  });

  it('refuse une date absente ou dans le futur', () => {
    const { c, envois, toastr } = monter();
    c.form = { dateNaissance: '', sexe: 'F' };
    c.valider();
    c.form = { dateNaissance: '2999-01-01', sexe: 'F' };
    c.valider();
    expect(envois).toHaveLength(0);
    expect(toastr.error).toHaveBeenCalledWith('PATIENT.COMPLETER_IDENTITE.ERR_DATE');
  });

  it('exige le sexe', () => {
    const { c, envois, toastr } = monter();
    c.form = { dateNaissance: '1990-05-14', sexe: '' };
    c.valider();
    expect(envois).toHaveLength(0);
    expect(toastr.error).toHaveBeenCalledWith('PATIENT.COMPLETER_IDENTITE.ERR_SEXE');
  });

  it('envoie la date et le sexe, puis previent le profil', () => {
    const { c, envois, complete } = monter();
    c.form = { dateNaissance: '1990-05-14', sexe: 'F' };
    c.valider();
    expect(envois).toEqual([{ dateNaissance: '1990-05-14', sexe: 'F' }]);
    expect(complete).toHaveBeenCalled();
  });
});
