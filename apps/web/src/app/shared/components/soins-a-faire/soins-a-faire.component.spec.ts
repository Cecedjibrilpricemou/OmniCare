// Les soins a faire (lot 8a, 2026-12-06) : patient par patient, les retards
// en orange ; un soin note quitte la liste.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { SoinsAFaireView } from '@baobaoheath/shared-types';

import { SoinsAFaireComponent } from './soins-a-faire.component';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const LISTE: SoinsAFaireView[] = [
  { idSejour: 'ho-2', patient: { prenom: 'Moussa', nom: 'Camara' }, lit: '101-A', service: 'Medecine', siBesoin: 0, aFaire: [
    { idLigne: 'lg-1', type: 'MEDICAMENT', libelle: 'Paracetamol 500 mg', dose: '1 comprime', voie: 'ORALE', prevueLe: '2026-12-06T08:00:00.000Z', etat: 'EN_RETARD' },
  ] },
  { idSejour: 'ho-3', patient: { prenom: 'Awa', nom: 'Diallo' }, lit: '102-B', service: 'Maternite', siBesoin: 1, aFaire: [
    { idLigne: 'lg-5', type: 'SOIN', libelle: 'Pansement', dose: null, voie: null, prevueLe: '2026-12-06T12:00:00.000Z', etat: 'A_FAIRE' },
  ] },
];

function monter(liste = LISTE) {
  const hospi = {
    soinsAFaire: vi.fn(() => of({ success: true, data: structuredClone(liste) })),
    administrer: vi.fn(() => of({ success: true, data: null })),
    releveEquipe: vi.fn(() => of({ success: true, data: [] })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [SoinsAFaireComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: HospitalisationService, useValue: hospi },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(SoinsAFaireComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, hospi };
}

describe('les soins a faire', () => {
  it('liste les patients, le retard en orange', () => {
    const { el, hospi } = monter();
    expect(hospi.soinsAFaire).toHaveBeenCalled();
    expect(el.querySelectorAll('[data-sejour]').length).toBe(2);
    expect(el.querySelector('[data-sejour="ho-2"] .bb-saf__soin--retard')).not.toBeNull();
    expect(el.querySelector('[data-sejour="ho-3"] .bb-saf__soin--retard')).toBeNull();
    expect(el.querySelector('[data-sejour="ho-3"] [data-role="si-besoin"]')).not.toBeNull();
  });

  it('rien a faire : un message', () => {
    const { el } = monter([]);
    expect(el.querySelector('[data-role="vide"]')).not.toBeNull();
  });

  it('un soin fait quitte la liste, et le patient sans rien d autre aussi', async () => {
    const { el, fixture, hospi } = monter();
    (el.querySelector('[data-sejour="ho-2"] [data-action="fait"]') as HTMLButtonElement).click();
    expect(hospi.administrer).toHaveBeenCalledWith('lg-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'FAIT' });
    await fixture.whenStable();
    expect(el.querySelector('[data-sejour="ho-2"]')).toBeNull();
    expect(el.querySelector('[data-sejour="ho-3"]')).not.toBeNull();
  });

  it('pas fait demande un motif', () => {
    const { c, hospi } = monter();
    const soin = LISTE[1].aFaire[0];
    c.nonFait.set({ idLigne: soin.idLigne, prevueLe: soin.prevueLe });
    c.pasFait(soin);
    expect(hospi.administrer).not.toHaveBeenCalled();
    c.motif.set('patient au bloc');
    c.pasFait(soin);
    expect(hospi.administrer).toHaveBeenCalledWith('lg-5', { prevueLe: '2026-12-06T12:00:00.000Z', statut: 'NON_FAIT', motif: 'patient au bloc' });
    // Le patient garde ses « si besoin » : il reste affiche.
    expect(c.patients().map((p) => p.idSejour)).toEqual(['ho-2', 'ho-3']);
  });

  it('le plan s ouvre dans l espace de l infirmier', () => {
    const { c } = monter();
    vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue('/infirmier/soins');
    expect(c.lienPlan('ho-2')).toBe('/infirmier/hospitalisations/ho-2/plan');
  });
});
