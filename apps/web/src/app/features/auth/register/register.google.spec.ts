// L'inscription par Google (2026-12-30).
//
// Ce que ce fichier tient :
//   - sans Google : le bouton est la, et le champ s'appelle « Ville » ;
//   - retour de Google : nom et e-mail pre-remplis, pas de mot de passe, et
//     le compte est cree avec telephone, naissance, sexe et ville ;
//   - demande expiree : la phrase, et le formulaire normal.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';

import { RegisterComponent } from './register.component';
import { AuthService } from '../../../core/services/auth.service';
import { GeographieService } from '../../../core/services/geographie.service';
import { I18nService } from '../../../shared/services/i18n.service';

async function monter(google: '1' | null, expire = false) {
  const auth = {
    register: vi.fn(() => of({})),
    inscriptionGoogleDemandee: vi.fn(() => expire
      ? throwError(() => ({ status: 400 }))
      : of({ prenom: 'Awa', nom: 'Camara', email: 'awa@gmail.com' })),
    terminerInscriptionGoogle: vi.fn(() => of({ id: 'u1', role: 'PATIENT' })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RegisterComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useValue: { t: (cle: string) => cle, lang: signal('fr') } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(google ? { google } : {}) } } },
      {
        provide: GeographieService,
        useValue: { libelle: () => 'Prefecture', configuration: signal(null), chargerConfiguration: () => of(null), nomsSuggeres: () => of([]) },
      },
    ],
  });
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(RegisterComponent);
  await fixture.whenStable();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, auth, navigate };
}

describe('inscription : Google', () => {
  it('sans Google : le bouton, le mot de passe, et « Ville » pour la prefecture', async () => {
    const { el, auth } = await monter(null);
    expect(auth.inscriptionGoogleDemandee).not.toHaveBeenCalled();
    expect(el.querySelector('app-bouton-google')).not.toBeNull();
    expect(el.querySelector('#motDePasse')).not.toBeNull();
    expect(el.querySelector('label[for="prefecture"]')?.textContent).toContain('AUTH.REGISTER.VILLE');
    expect(el.querySelector('#prefecture-msg')?.textContent).toContain('AUTH.REGISTER.VILLE_AIDE');
  });

  it('retour de Google : pre-rempli, sans e-mail ni mot de passe a saisir', async () => {
    const { el, c } = await monter('1');
    expect(c.formData.prenom).toBe('Awa');
    expect(c.formData.nom).toBe('Camara');
    expect(el.querySelector('[data-test="inscription-google"]')?.textContent).toContain('awa@gmail.com');
    expect(el.querySelector('#email')).toBeNull();
    expect(el.querySelector('#motDePasse')).toBeNull();
    expect(el.querySelector('app-bouton-google')).toBeNull();
  });

  it('cree le compte avec telephone, naissance, sexe et ville, puis ouvre l espace patient', async () => {
    const { c, auth, navigate } = await monter('1');
    c.formData = { ...c.formData, telephone: ' 620000001 ', dateNaissance: '1995-04-12', sexe: 'F', prefecture: ' Conakry ' };
    c.onSubmit();
    expect(auth.register).not.toHaveBeenCalled();
    expect(auth.terminerInscriptionGoogle).toHaveBeenCalledWith({
      nom: 'Camara', prenom: 'Awa', telephone: '620000001', dateNaissance: '1995-04-12', sexe: 'F', prefecture: 'Conakry',
    });
    expect(navigate).toHaveBeenCalledWith(['/patient/dashboard']);
  });

  it('demande expiree : la phrase, et le formulaire normal', async () => {
    const { el, c } = await monter('1', true);
    expect(c.google()).toBeNull();
    expect(el.querySelector('[data-test="message-google"]')?.textContent).toContain('AUTH.GOOGLE.INSCRIPTION_EXPIREE');
    expect(el.querySelector('#motDePasse')).not.toBeNull();
  });

  it('« Ce n est pas mon compte » vide le nom et revient au formulaire complet', async () => {
    const { c } = await monter('1');
    c.quitterGoogle();
    expect(c.google()).toBeNull();
    expect(c.formData.prenom).toBe('');
    expect(c.formData.email).toBe('');
  });
});
