// Les patients hospitalises (lot 7a, 2026-12-04) : installer dans un lit
// libre, transferer, decider la sortie ; une chambre d'un autre genre demande
// un motif ; le medecin voit d'abord ses patients.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { PlanLitsView, SejourView } from '@baobaoheath/shared-types';

import { HospitalisationsComponent } from './hospitalisations.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { PermissionsService } from '../../../core/services/permissions.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const base = {
  numeroVisite: 'EP-1', serviceSouhaite: null, consigne: null, decidePar: 'Dr Bah', decideLe: '2026-12-04T08:00:00.000Z',
  sortieLe: null, modeSortie: null, mouvements: [], idEpisode: 'ep-1',
};
const ATTENTE: SejourView = { ...base, id: 'ho-1', numero: 'HO-1', statut: 'A_INSTALLER', patient: { id: 'p-1', prenom: 'Awa', nom: 'Diallo', sexe: 'F' }, entreeLe: null, litActuel: null };
const INSTALLE: SejourView = { ...base, id: 'ho-2', numero: 'HO-2', statut: 'EN_COURS', patient: { id: 'p-2', prenom: 'Moussa', nom: 'Camara', sexe: 'M' }, entreeLe: '2026-12-04T09:00:00.000Z', litActuel: { id: 'l-a', code: '101-A', service: 'Medecine' } };
const PLAN: PlanLitsView = {
  services: [{ id: 'svc-1', nom: 'Medecine', chambres: [
    { id: 'ch-1', numero: '101', genre: 'MIXTE', categorie: 'VIP', prixNuitGnf: null, lits: [
      { id: 'l-a', code: '101-A', etat: 'LIBRE', motifHorsService: null, depuis: '', occupant: { idSejour: 'ho-2', patient: 'Moussa Camara', depuis: '' } },
      { id: 'l-b', code: '101-B', etat: 'LIBRE', motifHorsService: null, depuis: '', occupant: null },
      { id: 'l-c', code: '101-C', etat: 'A_NETTOYER', motifHorsService: null, depuis: '', occupant: null },
    ] },
    { id: 'ch-2', numero: '7', genre: 'HOMMES', categorie: 'Commune', prixNuitGnf: null, lits: [
      { id: 'l-h', code: '7-A', etat: 'LIBRE', motifHorsService: null, depuis: '', occupant: null },
    ] },
  ] }],
  compteurs: { total: 4, LIBRE: 2, A_NETTOYER: 1, HORS_SERVICE: 0, OCCUPE: 1 }, peutChangerEtat: true, voitPrix: false,
};

function monter(role: string, peut = true) {
  const hospi = {
    lister: vi.fn(() => of({ success: true, data: [ATTENTE, INSTALLE] })),
    installer: vi.fn(() => of({ success: true, data: INSTALLE })),
    transferer: vi.fn(() => of({ success: true, data: INSTALLE })),
    sortie: vi.fn(() => of({ success: true, data: INSTALLE })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [HospitalisationsComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: { get: vi.fn(() => of({ success: true, data: PLAN })) } },
      { provide: AuthService, useValue: { userRole: () => role } },
      { provide: HospitalisationService, useValue: hospi },
      { provide: PermissionsService, useValue: { charger: vi.fn(), permissions: signal(null), peut: () => peut } },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(HospitalisationsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, hospi };
}

describe('les patients hospitalises', () => {
  it('l accueil installe : seulement les lits libres et inoccupes', () => {
    const { c, el, hospi } = monter('AGENT_ACCUEIL');
    expect(hospi.lister).toHaveBeenCalledWith(false);
    (el.querySelector('[data-sejour="HO-1"] [data-action="installer"]') as HTMLButtonElement).click();
    expect(c.litsLibres().map((l) => l.code)).toEqual(['101-B', '7-A']);
    c.idLit.set('l-b');
    c.validerLit();
    expect(hospi.installer).toHaveBeenCalledWith('ho-1', { idLit: 'l-b' });
  });

  it('une chambre d un autre genre demande un motif', () => {
    const { c, hospi } = monter('INFIRMIER');
    c.ouvrirChoix(ATTENTE, 'installer');
    c.idLit.set('l-h');
    expect(c.autreGenre()).toBe(true);
    expect(c.peutValiderLit()).toBe(false);
    c.motifGenre.set('seule place libre');
    c.validerLit();
    expect(hospi.installer).toHaveBeenCalledWith('ho-1', { idLit: 'l-h', motifGenre: 'seule place libre' });
  });

  it('le medecin voit ses patients et decide la sortie ; il n installe pas', () => {
    const { c, el, fixture, hospi } = monter('MEDECIN');
    expect(hospi.lister).toHaveBeenCalledWith(true);
    expect(el.querySelector('[data-action="installer"]')).toBeNull();
    (el.querySelector('[data-sejour="HO-2"] [data-action="ouvrir-sortie"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    c.modeSortie.set('TRANSFERT_EXTERNE');
    (el.querySelector('[data-sejour="HO-2"] [data-action="sortie"]') as HTMLButtonElement).click();
    expect(hospi.sortie).toHaveBeenCalledWith('ho-2', { modeSortie: 'TRANSFERT_EXTERNE' });
  });

  it('un metier sans la permission n installe pas', () => {
    const { el } = monter('AGENT_ACCUEIL', false);
    expect(el.querySelector('[data-action="installer"]')).toBeNull();
    expect(el.querySelector('[data-action="transferer"]')).toBeNull();
  });
});
