// 2026-12-28 : l'application d'authentification du personnel, vue du
// directeur. Ce qui compte : indisponible tant que la plateforme ne l'a pas
// activee ; l'interrupteur ouvre la confirmation sans rien envoyer ; un
// directeur sans application ne peut pas l'exiger ; rien ne part sans mot de
// passe et 6 chiffres ; l'etat affiche est celui que rend l'API.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { ModifierSecuriteConnexionStructureDto, SecuriteConnexionStructureView } from '@baobaoheath/shared-types';

import { SecuriteConnexionStructureComponent } from './securite-connexion-structure.component';
import { ApiService } from '../../../core/services/api.service';

function vue(o: Partial<SecuriteConnexionStructureView> = {}): SecuriteConnexionStructureView {
  return { disponible: true, actif: false, depuis: null, adminAConfigure: true, personnel: { total: 30, configures: 8 }, ...o };
}

function monter(initiale: SecuriteConnexionStructureView, refus?: string) {
  const envois: ModifierSecuriteConnexionStructureDto[] = [];
  const api = {
    get: () => of({ success: true, data: initiale }),
    put: (_url: string, dto: ModifierSecuriteConnexionStructureDto) => {
      envois.push(dto);
      return refus ? throwError(() => ({ error: { error: refus } })) : of({ success: true, data: vue({ actif: dto.actif }) });
    },
  };
  TestBed.configureTestingModule({
    imports: [SecuriteConnexionStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success() {}, error() {} } },
    ],
  });
  const fixture = TestBed.createComponent(SecuriteConnexionStructureComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = () => { fixture.detectChanges(); return el; };
  return { c: fixture.componentInstance, el, rendre, envois };
}

describe('securite de connexion du personnel', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('pas encore activee par la plateforme : le dit, sans interrupteur', () => {
    const { el } = monter(vue({ disponible: false }));
    expect(el.querySelector('[data-role="indisponible"]')).not.toBeNull();
    expect(el.querySelector('mat-slide-toggle')).toBeNull();
  });

  it('montre le nombre de membres du personnel equipes', () => {
    const { el } = monter(vue());
    expect(el.querySelector('[data-role="compte"]')?.textContent).toContain('8 sur 30');
  });

  it('un directeur sans application : l’interrupteur est bloque et l’ecran dit quoi faire', () => {
    const { el } = monter(vue({ adminAConfigure: false }));
    expect(el.querySelector('[data-role="admin-sans-application"]')).not.toBeNull();
    expect(el.querySelector('mat-slide-toggle')?.querySelector('button')?.disabled).toBe(true);
  });

  it('basculer ouvre la confirmation sans rien envoyer ; sans mot de passe ou 6 chiffres, rien ne part', () => {
    const { c, rendre, envois } = monter(vue());
    c.demander(true);
    expect(rendre().querySelector('[data-role="confirmer"]')).not.toBeNull();
    c.code = '123456';
    c.confirmer();
    c.motDePasse = 'secret';
    c.code = '12a456';
    c.confirmer();
    expect(envois).toHaveLength(0);
    c.annuler();
    expect(rendre().querySelector('[data-role="confirmer"]')).toBeNull();
  });

  it('confirme : l’etat rendu par l’API s’affiche', () => {
    const { c, el, rendre, envois } = monter(vue());
    c.demander(true);
    c.motDePasse = 'secret';
    c.code = '123456';
    c.confirmer();
    expect(envois).toEqual([{ actif: true, motDePasse: 'secret', code: '123456' }]);
    expect(c.vue()?.actif).toBe(true);
    expect(rendre().querySelector('[data-role="confirmer"]')).toBeNull();
    expect(el.textContent).toContain('Application exigée');
  });

  it('refus : le message s’affiche, l’etat ne change pas, le code se vide', () => {
    const { c, rendre } = monter(vue(), 'Code incorrect.');
    c.demander(true);
    c.motDePasse = 'secret';
    c.code = '123456';
    c.confirmer();
    expect(c.vue()?.actif).toBe(false);
    expect(c.code).toBe('');
    expect(rendre().querySelector('[role="alert"]')?.textContent).toContain('Code incorrect.');
  });
});
