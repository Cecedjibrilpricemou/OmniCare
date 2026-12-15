// Les patients hospitalises (lot 7a, 2026-12-04) : installer dans un lit
// libre, transferer, decider la sortie ; une chambre d'un autre genre demande
// un motif ; le medecin voit d'abord ses patients.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
  sortieDecideeLe: null, accordAssureur: null, resteAPayerGnf: null, assure: false, caution: null, aRendreGnf: null,
};
const ATTENTE: SejourView = { ...base, id: 'ho-1', numero: 'HO-1', statut: 'A_INSTALLER', patient: { id: 'p-1', prenom: 'Awa', nom: 'Diallo', sexe: 'F' }, entreeLe: null, litActuel: null };
const INSTALLE: SejourView = { ...base, id: 'ho-2', numero: 'HO-2', statut: 'EN_COURS', patient: { id: 'p-2', prenom: 'Moussa', nom: 'Camara', sexe: 'M' }, entreeLe: '2026-12-04T09:00:00.000Z', litActuel: { id: 'l-a', code: '101-A', service: 'Medecine' } };
const DECIDEE: SejourView = { ...INSTALLE, id: 'ho-3', numero: 'HO-3', statut: 'SORTIE_DECIDEE', modeSortie: 'NORMALE', sortieDecideeLe: '2026-12-06T08:00:00.000Z', resteAPayerGnf: 150000 };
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

function monter(role: string, peut = true, sejours: SejourView[] = [ATTENTE, INSTALLE]) {
  const hospi = {
    lister: vi.fn(() => of({ success: true, data: sejours })),
    installer: vi.fn(() => of({ success: true, data: INSTALLE })),
    transferer: vi.fn(() => of({ success: true, data: INSTALLE })),
    sortie: vi.fn(() => of({ success: true, data: INSTALLE })),
    validerSortie: vi.fn(() => of({ success: true, data: { ...DECIDEE, statut: 'TERMINE' } })),
    noterAccord: vi.fn(() => of({ success: true, data: INSTALLE })),
    equipes: vi.fn(() => of({ success: true, data: null })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [HospitalisationsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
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
  // Les heures des equipes se reglent dans Parametres > Heures des equipes,
  // plus en haut de cette page de travail (2026-12-15).
  it('le directeur n y regle plus les heures des equipes', () => {
    const { el } = monter('ADMIN_STRUCTURE');
    expect(el.querySelector('app-equipes-soins')).toBeNull();
  });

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

describe('lot 7b : la sortie validee, l accord de l assureur', () => {
  it('soldee : la caisse valide sans accord de l administrateur', () => {
    const { c, el, fixture, hospi } = monter('CAISSIER', true, [{ ...DECIDEE, resteAPayerGnf: 0 }]);
    expect(el.querySelector('[data-sejour="HO-3"] [data-role="solde"]')).not.toBeNull();
    (el.querySelector('[data-sejour="HO-3"] [data-action="ouvrir-validation"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('input[type="password"]')).toBeNull();
    c.validerSortie({ ...DECIDEE, resteAPayerGnf: 0 });
    expect(hospi.validerSortie).toHaveBeenCalledWith('ho-3', {});
  });

  it('avec un reste a payer : le telephone et le mot de passe de l administrateur', () => {
    const { c, el, fixture, hospi } = monter('AGENT_ACCUEIL', true, [DECIDEE]);
    expect(el.querySelector('[data-sejour="HO-3"] [data-role="reste"]')).not.toBeNull();
    c.ouvrirValidation(DECIDEE);
    fixture.detectChanges();
    expect(el.querySelector('input[type="password"]')).not.toBeNull();
    expect(c.peutConfirmerSortie(DECIDEE)).toBe(false);
    c.validerSortie(DECIDEE);
    expect(hospi.validerSortie).not.toHaveBeenCalled();
    c.accordTelephone.set(' 620000001 ');
    c.accordMotDePasse.set('secret');
    c.validerSortie(DECIDEE);
    expect(hospi.validerSortie).toHaveBeenCalledWith('ho-3', { autorisation: { telephone: '620000001', motDePasse: 'secret' } });
    // Le mot de passe ne reste pas a l ecran.
    expect(c.accordMotDePasse()).toBe('');
  });

  it('le medecin voit la sortie en attente, sans pouvoir la valider', () => {
    const { el } = monter('MEDECIN', true, [{ ...DECIDEE, resteAPayerGnf: null }]);
    expect(el.querySelector('[data-role="sorties"]')!.textContent).toContain('HOSPI.ATTENTE_VALIDATION');
    expect(el.querySelector('[data-action="ouvrir-validation"]')).toBeNull();
  });

  it('un patient assure sans accord : l accueil note l accord de l assureur', () => {
    const ASSURE: SejourView = { ...INSTALLE, assure: true };
    const { c, el, fixture, hospi } = monter('AGENT_ACCUEIL', true, [ASSURE]);
    expect(el.querySelector('[data-sejour="HO-2"] [data-role="sans-accord"]')).not.toBeNull();
    (el.querySelector('[data-sejour="HO-2"] [data-action="ouvrir-accord"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    c.numeroAccord.set(' NSIA-AP-42 ');
    c.plafondAccord.set(500000);
    c.noterAccord(ASSURE);
    expect(hospi.noterAccord).toHaveBeenCalledWith('ho-2', { numero: 'NSIA-AP-42', plafondGnf: 500000 });
  });

  it('un accord deja note s affiche', () => {
    const { el } = monter('AGENT_ACCUEIL', true, [{ ...INSTALLE, assure: true, accordAssureur: { numero: 'AP-1', plafondGnf: null } }]);
    expect(el.querySelector('[data-sejour="HO-2"] [data-role="accord"]')!.textContent).toContain('HOSPI.ACCORD_AFFICHE');
    expect(el.querySelector('[data-action="ouvrir-accord"]')).toBeNull();
  });
});

describe('lot 7c : la caution, le trop-percu', () => {
  it('la caution non versee se voit ; versee, aussi', () => {
    const { el } = monter('AGENT_ACCUEIL', true, [
      { ...ATTENTE, caution: { demandeeGnf: 500000, verseeGnf: 0, restanteGnf: 500000 } },
      { ...INSTALLE, caution: { demandeeGnf: 500000, verseeGnf: 500000, restanteGnf: 0 } },
    ]);
    expect(el.querySelector('[data-sejour="HO-1"] [data-role="caution-manquante"]')).not.toBeNull();
    expect(el.querySelector('[data-sejour="HO-2"] [data-role="caution-versee"]')).not.toBeNull();
  });

  it('une sortie avec un trop-percu : a rendre a la caisse', () => {
    const { el } = monter('AGENT_ACCUEIL', true, [{ ...DECIDEE, resteAPayerGnf: 0, aRendreGnf: 200000 }]);
    expect(el.querySelector('[data-sejour="HO-3"] [data-role="a-rendre"]')).not.toBeNull();
    expect(el.querySelector('[data-sejour="HO-3"] [data-role="solde"]')).toBeNull();
  });

  // Lot 8a : le plan de soins, pour les soignants seulement.
  it('le plan de soins s ouvre pour les soignants, jamais pour la caisse ni l accueil', () => {
    for (const role of ['INFIRMIER', 'MEDECIN', 'SAGE_FEMME']) {
      const { el } = monter(role, true, [ATTENTE, INSTALLE, DECIDEE]);
      expect(el.querySelectorAll('[data-action="plan-soins"]').length).toBe(3);
      expect(el.querySelector('[data-sejour="HO-2"] [data-action="plan-soins"]')?.getAttribute('href')).toBe('/ho-2/plan');
    }
    for (const role of ['CAISSIER', 'AGENT_ACCUEIL', 'ADMIN_STRUCTURE']) {
      const { el } = monter(role, true, [ATTENTE, INSTALLE, DECIDEE]);
      expect(el.querySelector('[data-action="plan-soins"]')).toBeNull();
    }
  });
});
