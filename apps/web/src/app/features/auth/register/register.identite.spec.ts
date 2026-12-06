// 2026-12-06 : l'inscription demande la date de naissance, le sexe et la
// prefecture. Avant, le serveur posait 01/01/2000, M et Conakry pour tous.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';

import { RegisterComponent } from './register.component';
import { AuthService } from '../../../core/services/auth.service';
import { GeographieService } from '../../../core/services/geographie.service';
import { I18nService } from '../../../shared/services/i18n.service';
import type { RegisterPayload } from '../../../core/models/user.model';

function monter() {
  const envois: RegisterPayload[] = [];
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    imports: [RegisterComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: AuthService, useValue: { register: (p: RegisterPayload) => { envois.push(p); return of({}); } } },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useValue: { t: (cle: string) => cle, lang: signal('fr') } },
      {
        provide: GeographieService,
        useValue: { libelle: () => 'Prefecture', configuration: signal(null), chargerConfiguration: () => of(null), nomsSuggeres: () => of([]) },
      },
    ],
  });
  TestBed.overrideComponent(RegisterComponent, { set: { template: '' } });
  const fixture = TestBed.createComponent(RegisterComponent);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  c.formData = {
    nom: 'Camara', prenom: 'Fanta', telephone: '620000001', email: '', motDePasse: 'Kola-Bleue-83',
    dateNaissance: '1993-07-21', sexe: 'F', prefecture: ' Kindia ',
  };
  c.confirmMotDePasse = 'Kola-Bleue-83';
  return { c, envois, toastr };
}

describe('inscription : date de naissance, sexe, prefecture', () => {
  beforeEach(() => TestBed.resetTestingModule());
  afterEach(() => vi.useRealTimers());

  it('envoie ce que le patient a donne', () => {
    vi.useFakeTimers();
    const { c, envois } = monter();
    c.onSubmit();
    expect(envois[0]).toMatchObject({ dateNaissance: '1993-07-21', sexe: 'F', prefecture: 'Kindia' });
  });

  it.each([
    ['sans date', { dateNaissance: '' }, 'AUTH.REGISTER.ERR_BIRTH'],
    ['date dans le futur', { dateNaissance: '2999-01-01' }, 'AUTH.REGISTER.ERR_BIRTH'],
    ['sans sexe', { sexe: '' as const }, 'AUTH.REGISTER.ERR_SEX'],
    ['sans prefecture', { prefecture: '  ' }, 'AUTH.REGISTER.ERR_PREFECTURE'],
  ])('refuse %s', (_cas, manque, message) => {
    const { c, envois, toastr } = monter();
    c.formData = { ...c.formData, ...manque };
    c.onSubmit();
    expect(envois).toHaveLength(0);
    expect(toastr.error).toHaveBeenCalledWith(message, 'AUTH.REGISTER.ERR_TITLE');
  });
});
