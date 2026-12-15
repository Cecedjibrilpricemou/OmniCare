// Le plan des lits (lot 6b, 2026-12-04) : compteurs, filtres, menage par
// l'accueil et les infirmiers, lecture seule pour le medecin, sans prix pour
// les soignants.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { PlanLitsView } from '@baobaoheath/shared-types';

import { PlanLitsComponent } from './plan-lits.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const PLAN: PlanLitsView = {
  services: [
    {
      id: 'svc-1', nom: 'Maternite', chambres: [{
        id: 'ch-101', numero: '101', genre: 'FEMMES', categorie: 'VIP', prixNuitGnf: 300000,
        lits: [
          { id: 'l-a', code: '101-A', etat: 'LIBRE', motifHorsService: null, depuis: '2026-12-04T08:00:00.000Z', occupant: null },
          { id: 'l-b', code: '101-B', etat: 'A_NETTOYER', motifHorsService: null, depuis: '2026-12-04T08:00:00.000Z', occupant: null },
          { id: 'l-c', code: '101-C', etat: 'HORS_SERVICE', motifHorsService: 'sommier casse', depuis: '2026-12-04T08:00:00.000Z', occupant: null },
        ],
      }],
    },
    {
      id: null, nom: null, chambres: [{
        id: 'ch-7', numero: '7', genre: 'MIXTE', categorie: 'Commune', prixNuitGnf: 50000,
        lits: [{ id: 'l-7a', code: '7-A', etat: 'A_NETTOYER', motifHorsService: null, depuis: '2026-12-04T08:00:00.000Z', occupant: null }],
      }],
    },
  ],
  compteurs: { total: 4, LIBRE: 1, A_NETTOYER: 2, HORS_SERVICE: 1, OCCUPE: 0 },
  peutChangerEtat: true,
  voitPrix: true,
};

function monter(plan: PlanLitsView = PLAN, erreur?: { status: number }, role = 'AGENT_ACCUEIL') {
  const api = {
    get: vi.fn(() => (erreur ? throwError(() => erreur) : of({ success: true, data: plan }))),
    patch: vi.fn(() => of({ success: true, data: plan })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PlanLitsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: AuthService, useValue: { userRole: signal(role) } },
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(PlanLitsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('le plan des lits', () => {
  it('montre les compteurs, les chambres par service et le prix pour l accueil', () => {
    const { el } = monter();
    expect(el.querySelector('[data-role="compteurs"]')!.textContent).toContain('4');
    expect(el.querySelector('[data-lit="101-C"]')!.getAttribute('aria-label')).toContain('ADMIN_STRUCTURE.CHAMBRES.ETAT_HORS_SERVICE');
    expect(el.querySelector('[data-role="prix"]')!.textContent).toContain('300');
  });

  it('sans prix pour les soignants ; le medecin ne touche a rien', () => {
    const soignant: PlanLitsView = {
      ...PLAN, peutChangerEtat: false, voitPrix: false,
      services: PLAN.services.map((s) => ({ ...s, chambres: s.chambres.map((c) => ({ ...c, prixNuitGnf: null })) })),
    };
    const { el, c } = monter(soignant);
    expect(el.querySelector('[data-role="prix"]')).toBeNull();
    expect((el.querySelector('[data-lit="101-A"]') as HTMLButtonElement).disabled).toBe(true);
    c.choisir(soignant.services[0]!.chambres[0]!.lits[0]!);
    expect(c.litChoisi()).toBeNull();
  });

  it('filtre par service, et seulement les lits libres', () => {
    const { c } = monter();
    c.filtreService.set('-');
    expect(c.services().map((s) => s.nom)).toEqual([null]);
    c.filtreService.set('');
    c.seulementLibres.set(true);
    expect(c.services().flatMap((s) => s.chambres.flatMap((ch) => ch.lits.map((l) => l.code)))).toEqual(['101-A']);
  });

  it('le menage : a nettoyer devient libre', () => {
    const { c, el, fixture, api } = monter();
    (el.querySelector('[data-lit="101-B"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    (el.querySelector('[data-action="libre"]') as HTMLButtonElement).click();
    expect(api.patch).toHaveBeenCalledWith('/lits/l-b/etat', { etat: 'LIBRE' });
    expect(c.litChoisi()).toBeNull();
  });

  it('un lit hors service : son motif, pas de bouton', () => {
    const { el, fixture } = monter();
    (el.querySelector('[data-lit="101-C"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    const actions = el.querySelector('[data-role="actions"]')!;
    expect(actions.textContent).toContain('sommier casse');
    expect(actions.querySelector('button')).toBeNull();
  });

  it('sans etablissement : on le dit simplement', () => {
    const { el } = monter(PLAN, { status: 403 });
    expect(el.querySelector('[data-role="sans-etablissement"]')).not.toBeNull();
  });

  it('aucune chambre declaree : le personnel lit qui les cree', () => {
    const { el } = monter({ ...PLAN, services: [], compteurs: { total: 0, LIBRE: 0, A_NETTOYER: 0, HORS_SERVICE: 0, OCCUPE: 0 } });
    expect(el.querySelector('[data-role="vide"]')?.textContent).toContain('PLAN_LITS.VIDE');
    expect(el.querySelector('[data-action="creer-chambres"]')).toBeNull();
  });

  it('aucune chambre declaree : le directeur va droit a « Chambres et lits »', () => {
    const vide = { ...PLAN, services: [], compteurs: { total: 0, LIBRE: 0, A_NETTOYER: 0, HORS_SERVICE: 0, OCCUPE: 0 } };
    const { el } = monter(vide, undefined, 'ADMIN_STRUCTURE');
    expect(el.querySelector('[data-role="vide"]')?.textContent).toContain('PLAN_LITS.VIDE_DIRECTEUR');
    expect(el.querySelector('[data-action="creer-chambres"]')?.getAttribute('href')).toBe('/hopital/chambres');
  });

  it('un lit occupe : le nom du patient, et pas de menage (lot 7)', () => {
    const occupe: PlanLitsView = {
      ...PLAN,
      services: [{ ...PLAN.services[0]!, chambres: [{ ...PLAN.services[0]!.chambres[0]!, lits: [
        { id: 'l-a', code: '101-A', etat: 'LIBRE', motifHorsService: null, depuis: '2026-12-04T08:00:00.000Z', occupant: { idSejour: 'ho-1', patient: 'Moussa Camara', depuis: '2026-12-04T09:00:00.000Z' } },
      ] }] }],
    };
    const { c, el, fixture } = monter(occupe);
    expect(el.querySelector('[data-lit="101-A"]')!.textContent).toContain('Moussa Camara');
    (el.querySelector('[data-lit="101-A"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('[data-role="occupant"]')).not.toBeNull();
    expect(el.querySelector('[data-role="actions"] button')).toBeNull();
    c.seulementLibres.set(true);
    expect(c.services()).toEqual([]);
  });
});
