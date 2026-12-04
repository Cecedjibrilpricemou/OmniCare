// L'hospitalisation, vue depuis la visite (lot 7a, 2026-12-04) : decider,
// retirer la decision, decider la sortie.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { SejourView } from '@baobaoheath/shared-types';

import { HospitalisationVisiteComponent } from './hospitalisation-visite.component';
import { ApiService } from '../../../core/services/api.service';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const SEJOUR: SejourView = {
  id: 'ho-1', numero: 'HO-1', statut: 'A_INSTALLER', idEpisode: 'ep-1', numeroVisite: 'EP-1',
  patient: { id: 'p-1', prenom: 'Awa', nom: 'Diallo', sexe: 'F' }, serviceSouhaite: null, consigne: 'chambre seule',
  decidePar: 'Dr Bah', decideLe: '2026-12-04T08:00:00.000Z', entreeLe: null, sortieLe: null, modeSortie: null, litActuel: null, mouvements: [],
  sortieDecideeLe: null, accordAssureur: null, resteAPayerGnf: null, assure: false, caution: null, aRendreGnf: null,
};

function monter(sejour: SejourView | null, terminee = false) {
  const hospi = {
    deLaVisite: vi.fn(() => of({ success: true, data: sejour })),
    hospitaliser: vi.fn(() => of({ success: true, data: SEJOUR })),
    annuler: vi.fn(() => of({ success: true, data: { ...SEJOUR, statut: 'ANNULE' } })),
    sortie: vi.fn(() => of({ success: true, data: { ...SEJOUR, statut: 'TERMINE', sortieLe: '2026-12-05T10:00:00.000Z', modeSortie: 'NORMALE' } })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [HospitalisationVisiteComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: { get: vi.fn(() => of({ success: true, data: [{ id: 'svc-1', nom: 'Maternite', actif: true, nbMedecins: 1 }] })) } },
      { provide: HospitalisationService, useValue: hospi },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(HospitalisationVisiteComponent);
  fixture.componentRef.setInput('idEpisode', 'ep-1');
  fixture.componentRef.setInput('visiteTerminee', terminee);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, hospi };
}

describe('l hospitalisation depuis la visite', () => {
  it('le praticien decide, avec un service et une consigne', () => {
    const { c, el, fixture, hospi } = monter(null);
    (el.querySelector('[data-action="hospitaliser"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(c.services().map((s) => s.nom)).toEqual(['Maternite']);
    c.idService.set('svc-1');
    c.consigne.set(' chambre seule ');
    c.hospitaliser();
    expect(hospi.hospitaliser).toHaveBeenCalledWith('ep-1', { idServiceSouhaite: 'svc-1', consigne: 'chambre seule' });
    expect(c.sejour()?.statut).toBe('A_INSTALLER');
  });

  it('en attente d un lit : la decision se retire', () => {
    const { el, hospi } = monter(SEJOUR);
    expect(el.querySelector('[data-role="etat"]')!.textContent).toContain('HOSPI.ATTENTE_LIT');
    (el.querySelector('[data-action="annuler"]') as HTMLButtonElement).click();
    expect(hospi.annuler).toHaveBeenCalledWith('ho-1');
  });

  it('installe : le praticien decide la sortie', () => {
    const { c, el, fixture, hospi } = monter({ ...SEJOUR, statut: 'EN_COURS', entreeLe: '2026-12-04T09:00:00.000Z', litActuel: { id: 'l-a', code: '101-A', service: null } });
    (el.querySelector('[data-action="ouvrir-sortie"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    c.modeSortie.set('CONTRE_AVIS_MEDICAL');
    c.sortir();
    expect(hospi.sortie).toHaveBeenCalledWith('ho-1', { modeSortie: 'CONTRE_AVIS_MEDICAL' });
  });

  it('sortie decidee : en attente de validation a l accueil', () => {
    const { el } = monter({ ...SEJOUR, statut: 'SORTIE_DECIDEE', modeSortie: 'NORMALE', sortieDecideeLe: '2026-12-06T08:00:00.000Z', litActuel: { id: 'l-a', code: '101-A', service: null } });
    expect(el.querySelector('[data-role="etat"]')!.textContent).toContain('HOSPI.SORTIE_DECIDEE_LE');
    expect(el.textContent).toContain('HOSPI.ATTENTE_VALIDATION');
    expect(el.querySelector('[data-action="ouvrir-sortie"]')).toBeNull();
  });

  it('une visite close ne propose plus d hospitaliser', () => {
    const { el } = monter(null, true);
    expect(el.querySelector('[data-action="hospitaliser"]')).toBeNull();
  });
});
