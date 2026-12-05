// La page ouverte par un QR code (2026-12-04) : authentique ou non, rien de
// personnel ; un professionnel connecte poursuit dans son espace.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { VerificationQrView } from '@baobaoheath/shared-types';

import { VerifQrComponent } from './verif-qr.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter(type: string, reponse: VerificationQrView | 'erreur', role: string | null = null) {
  const api = { get: vi.fn(() => (reponse === 'erreur' ? throwError(() => new Error('x')) : of({ success: true, data: reponse }))) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [VerifQrComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ type, code: 'cmabc123def' }) } } },
      { provide: ApiService, useValue: api },
      { provide: AuthService, useValue: { isAuthenticated: () => !!role, userRole: () => role } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  TestBed.overrideComponent(VerifQrComponent, { set: { imports: [], template: '' } });
  const fixture = TestBed.createComponent(VerifQrComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, api };
}

const vue = (v: Partial<VerificationQrView>): VerificationQrView => ({ type: 'patient', reconnu: true, valide: true, statut: null, dateFin: null, ...v });

describe('la page d un QR code', () => {
  it('interroge le serveur et dit valide', () => {
    const { c, api } = monter('patient', vue({}));
    expect(api.get).toHaveBeenCalledWith('/qr/patient/cmabc123def');
    expect(c.etat()).toBe('valide');
  });

  it('carte expiree : authentique mais non valide', () => {
    const { c } = monter('carte', vue({ type: 'carte', valide: false, statut: 'EXPIRE' }));
    expect(c.etat()).toBe('invalide');
  });

  it('code inconnu, type inconnu, serveur muet', () => {
    expect(monter('livreur', vue({ type: 'livreur', reconnu: false, valide: false })).c.etat()).toBe('inconnu');
    const t = monter('ordonnance', vue({}));
    expect(t.c.etat()).toBe('inconnu');
    expect(t.api.get).not.toHaveBeenCalled();
    expect(monter('patient', 'erreur').c.etat()).toBe('erreur');
  });

  it('le QR d une structure : active ou non, et jamais de suite vers un espace', () => {
    const { c, api } = monter('structure', vue({ type: 'structure' }), 'PHARMACIEN');
    expect(api.get).toHaveBeenCalledWith('/qr/structure/cmabc123def');
    expect(c.etat()).toBe('valide');
    expect(c.suite()).toBeNull();
    expect(monter('structure', vue({ type: 'structure', valide: false })).c.etat()).toBe('invalide');
  });

  it('un professionnel connecte poursuit dans le bon ecran ; les autres non', () => {
    expect(monter('patient', vue({}), 'PHARMACIEN').c.suite()).toBe('/pharmacien/ordonnances');
    expect(monter('carte', vue({ type: 'carte' }), 'CAISSIER').c.suite()).toBe('/hopital/caisse');
    expect(monter('livreur', vue({ type: 'livreur' }), 'PHARMACIEN').c.suite()).toBe('/pharmacien/commandes');
    expect(monter('patient', vue({}), 'PATIENT').c.suite()).toBeNull();
    expect(monter('patient', vue({}), null).c.suite()).toBeNull();
    expect(monter('patient', vue({ reconnu: false, valide: false }), 'PHARMACIEN').c.suite()).toBeNull();
  });
});
