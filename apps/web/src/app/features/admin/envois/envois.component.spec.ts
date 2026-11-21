// L'ecran du registre des envois (P9).
//
// Ce que ce fichier tient :
//   - il s'ouvre sur les echecs, ce qui demande une action ;
//   - un message renvoyable a son bouton, et le renvoi relit la liste ;
//   - un message sensible n'a pas de bouton : il se redemande, l'ecran le dit ;
//   - un compteur filtre le tableau.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { EnvoiSortantView } from '@baobaoheath/shared-types';

import { EnvoisComponent } from './envois.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const envoi = (o: Partial<EnvoiSortantView> = {}): EnvoiSortantView => ({
  id: 'ev-1', canal: 'SMS', destinataire: '620000001', apercu: 'KENEYA: rendez-vous demain.', sensible: false,
  statut: 'ECHEC', tentatives: 2, derniereErreur: 'operateur indisponible',
  prochaineTentativeLe: '2026-11-22T10:10:00.000Z', envoyeLe: null, creeLe: '2026-11-22T10:00:00.000Z',
  renvoyable: true, ...o,
});

function monter(envois: EnvoiSortantView[]) {
  const page = { envois, meta: { total: envois.length, page: 1, limit: 50, totalPages: 1 }, compteurs: { ENVOYE: 40, ECHEC: 2, ABANDONNE: 1 } };
  const service = {
    envois: vi.fn(() => of({ success: true, data: page })),
    renvoyerEnvoi: vi.fn(() => of({ success: true, data: envoi({ statut: 'ENVOYE' }) })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [EnvoisComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(EnvoisComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

describe('le registre des envois', () => {
  it("s'ouvre sur les echecs", () => {
    const { service } = monter([envoi()]);
    expect(service.envois).toHaveBeenCalledWith(expect.objectContaining({ statut: 'ECHEC', page: 1 }));
  });

  it("montre les compteurs, le message et la cause de l'echec", () => {
    const { el } = monter([envoi()]);
    expect(el.querySelector('.envois-compteur--envoye .envois-compteur__nombre')!.textContent).toContain('40');
    const ligne = el.querySelector('tbody tr')!;
    expect(ligne.textContent).toContain('KENEYA: rendez-vous demain.');
    expect(ligne.querySelector('.envois-table__erreur')!.textContent).toContain('operateur indisponible');
  });

  it('renvoie un message, le dit, puis relit la liste', () => {
    const { el, service, toastr } = monter([envoi()]);
    (el.querySelector('.envois-table__action button') as HTMLButtonElement).click();
    expect(service.renvoyerEnvoi).toHaveBeenCalledWith('ev-1');
    expect(toastr.success).toHaveBeenCalledWith('ADMIN.ENVOIS.RENVOYE');
    expect(service.envois).toHaveBeenCalledTimes(2);
  });

  it("un renvoi rate affiche la cause donnee par le serveur, et relit (le compteur d'essais a bouge)", () => {
    const { c, service, toastr } = monter([envoi()]);
    service.renvoyerEnvoi.mockReturnValue(throwError(() => ({ error: { error: 'Le renvoi a échoué : Brevo' } })) as never);
    c.renvoyer(envoi());
    expect(toastr.error).toHaveBeenCalledWith('Le renvoi a échoué : Brevo');
    expect(service.envois).toHaveBeenCalledTimes(2);
    expect(c.enRenvoi()).toBeNull();
  });

  it("un message sensible n'a pas de bouton : il se redemande", () => {
    const { el } = monter([envoi({ sensible: true, apercu: null, renvoyable: false, statut: 'ABANDONNE' })]);
    expect(el.querySelector('.envois-table__action button')).toBeNull();
    expect(el.querySelector('tbody')!.textContent).toContain('ADMIN.ENVOIS.SENSIBLE');
    expect(el.querySelector('.envois-table__action')!.textContent).toContain('ADMIN.ENVOIS.A_REDEMANDER');
  });

  it('un compteur filtre le tableau sur son statut', () => {
    const { el, service } = monter([envoi()]);
    (el.querySelector('.envois-compteur--abandonne') as HTMLButtonElement).click();
    expect(service.envois).toHaveBeenLastCalledWith(expect.objectContaining({ statut: 'ABANDONNE' }));
  });
});
