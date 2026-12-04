// Le plan de soins (lot 8a, 2026-12-06) : le medecin ecrit et arrete des
// lignes ; tout soignant note un creneau fait ou pas fait (avec motif) et donne
// une prise « si besoin » dans la limite du jour.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { LignePlanSoinsView, PlanSoinsView } from '@baobaoheath/shared-types';

import { PlanSoinsComponent } from './plan-soins.component';
import { ApiService } from '../../../core/services/api.service';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const ligne = (l: Partial<LignePlanSoinsView>): LignePlanSoinsView => ({
  id: 'lg-1', type: 'MEDICAMENT', quantiteParPrise: 1, apporteParPatient: false, libelle: 'Paracetamol 500 mg', dose: '1 comprime', voie: 'ORALE', heures: [8, 20],
  siBesoin: false, maxParJour: null, debut: '2026-12-06T07:00:00.000Z', fin: null, prescripteur: 'Dr Bah',
  creeLe: '2026-12-06T07:00:00.000Z', arreteeLe: null, arreteePar: null, motifArret: null, active: true,
  creneaux: [], prisesDuJour: 0, prises: [], ...l,
});
const MED = ligne({
  creneaux: [
    { prevueLe: '2026-12-06T08:00:00.000Z', etat: 'EN_RETARD', faiteLe: null, par: null, motif: null },
    { prevueLe: '2026-12-06T20:00:00.000Z', etat: 'A_VENIR', faiteLe: null, par: null, motif: null },
  ],
});
const SB = ligne({ id: 'lg-2', libelle: 'Tramadol', heures: [], siBesoin: true, maxParJour: 2, prisesDuJour: 2 });
const CONS = ligne({ id: 'lg-3', type: 'CONSIGNE', libelle: 'A jeun', dose: null, voie: null, heures: [] });
const FINIE = ligne({ id: 'lg-4', libelle: 'Ceftriaxone', active: false, arreteeLe: '2026-12-06T10:00:00.000Z', arreteePar: 'Dr Bah', motifArret: 'allergie' });

function planDe(peutPrescrire: boolean, lignes = [MED, SB, CONS, FINIE]): PlanSoinsView {
  return { sejour: { id: 'ho-2', numero: 'HO-2', statut: 'EN_COURS', patient: { prenom: 'Moussa', nom: 'Camara' }, lit: '101-A' }, lignes, peutPrescrire };
}

function monter(peutPrescrire: boolean) {
  const plan = planDe(peutPrescrire);
  const hospi = {
    plan: vi.fn(() => of({ success: true, data: plan })),
    ajouterLigne: vi.fn(() => of({ success: true, data: plan })),
    arreterLigne: vi.fn(() => of({ success: true, data: plan })),
    administrer: vi.fn(() => of({ success: true, data: plan })),
    releves: vi.fn(() => of({ success: true, data: null })),
  };
  const api = { get: vi.fn(() => of({ success: true, data: [
    { id: 'm-1', libelle: 'Paracetamol', categorie: 'MEDICAMENT', dci: 'paracetamol', dosage: '500 mg', forme: 'comprime' },
    { id: 'm-2', libelle: 'Lait 1er age', categorie: 'LAIT_INFANTILE' },
  ] })) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [PlanSoinsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'ho-2' }) } } },
      { provide: ApiService, useValue: api },
      { provide: HospitalisationService, useValue: hospi },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(PlanSoinsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, hospi, api };
}

describe('le plan de soins', () => {
  it('l infirmier voit le plan sans pouvoir prescrire ni arreter', () => {
    const { el, hospi, api } = monter(false);
    expect(hospi.plan).toHaveBeenCalledWith('ho-2');
    expect(api.get).not.toHaveBeenCalled();
    expect(el.querySelector('[data-role="prescrire"]')).toBeNull();
    expect(el.querySelector('[data-action="arreter"]')).toBeNull();
    expect(el.querySelector('[data-role="consignes"]')?.textContent).toContain('A jeun');
    expect(el.querySelector('.bb-plan__creneau--EN_RETARD')).not.toBeNull();
    // Le creneau a venir ne se note pas encore.
    expect(el.querySelectorAll('[data-ligne="lg-1"] [data-action="fait"]').length).toBe(1);
  });

  it('un creneau en retard se note fait', () => {
    const { el, hospi } = monter(false);
    (el.querySelector('[data-ligne="lg-1"] [data-action="fait"]') as HTMLButtonElement).click();
    expect(hospi.administrer).toHaveBeenCalledWith('lg-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'FAIT' });
  });

  it('pas fait demande un motif', async () => {
    const { c, el, fixture, hospi } = monter(false);
    (el.querySelector('[data-ligne="lg-1"] [data-action="pas-fait"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('[data-role="motif-non-fait"]')).not.toBeNull();
    c.pasFait(MED);
    expect(hospi.administrer).not.toHaveBeenCalled();
    c.motifNonFait.set('patient refuse');
    c.pasFait(MED);
    expect(hospi.administrer).toHaveBeenCalledWith('lg-1', { prevueLe: '2026-12-06T08:00:00.000Z', statut: 'NON_FAIT', motif: 'patient refuse' });
  });

  it('si besoin : pas au-dela du maximum du jour', () => {
    const { c, el, hospi } = monter(false);
    expect((el.querySelector('[data-ligne="lg-2"] [data-action="donner"]') as HTMLButtonElement).disabled).toBe(true);
    c.donner(SB);
    expect(hospi.administrer).not.toHaveBeenCalled();
    c.donner({ ...SB, prisesDuJour: 1 });
    expect(hospi.administrer).toHaveBeenCalledWith('lg-2', { statut: 'FAIT' });
  });

  it('les lignes arretees sont repliees, avec le motif', async () => {
    const { el, fixture } = monter(false);
    expect(el.textContent).not.toContain('Ceftriaxone');
    (el.querySelector('[data-role="terminees"] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Ceftriaxone');
  });

  it('le medecin prescrit un medicament de la liste, a heures fixes', () => {
    const { c, hospi, api } = monter(true);
    expect(api.get).toHaveBeenCalledWith('/medicaments');
    expect(c.medicaments().map((m) => m.id)).toEqual(['m-1']);
    c.ouvrirFormulaire('MEDICAMENT');
    expect(c.peutAjouter()).toBe(false);
    c.idMedicament.set('m-1');
    c.dose.set(' 1 comprime ');
    c.basculerHeure(20, true);
    c.basculerHeure(8, true);
    c.dureeJours.set(5);
    expect(c.peutAjouter()).toBe(true);
    c.ajouter();
    expect(hospi.ajouterLigne).toHaveBeenCalledWith('ho-2', { type: 'MEDICAMENT', idMedicament: 'm-1', dose: '1 comprime', voie: 'ORALE', quantiteParPrise: 1, heures: [8, 20], dureeJours: 5 });
    expect(c.formulaire()).toBe(false);
  });

  // Lot 9b : la quantite par prise, et le medicament apporte par le patient.
  it('quantite par prise et medicament apporte par le patient', () => {
    const { c, hospi } = monter(true);
    c.ouvrirFormulaire('MEDICAMENT');
    c.idMedicament.set('m-1');
    c.dose.set('1 g');
    c.basculerHeure(8, true);
    c.quantiteParPrise.set(0);
    expect(c.peutAjouter()).toBe(false);
    c.quantiteParPrise.set(2);
    c.apporteParPatient.set(true);
    c.ajouter();
    expect(hospi.ajouterLigne).toHaveBeenCalledWith('ho-2', { type: 'MEDICAMENT', idMedicament: 'm-1', dose: '1 g', voie: 'ORALE', quantiteParPrise: 2, apporteParPatient: true, heures: [8] });
  });

  it('si besoin : le maximum par jour remplace les heures', () => {
    const { c, hospi } = monter(true);
    c.ouvrirFormulaire('SOIN');
    c.libelle.set('Aspiration');
    c.siBesoin.set(true);
    c.maxParJour.set(4);
    c.ajouter();
    expect(hospi.ajouterLigne).toHaveBeenCalledWith('ho-2', { type: 'SOIN', libelle: 'Aspiration', siBesoin: true, maxParJour: 4 });
  });

  it('une consigne n a ni heure ni duree', () => {
    const { c, hospi } = monter(true);
    c.ouvrirFormulaire('CONSIGNE');
    c.libelle.set('Surveiller la diurese');
    c.ajouter();
    expect(hospi.ajouterLigne).toHaveBeenCalledWith('ho-2', { type: 'CONSIGNE', libelle: 'Surveiller la diurese' });
  });

  it('arreter une ligne demande un motif', () => {
    const { c, el, hospi } = monter(true);
    expect(el.querySelector('[data-action="arreter"]')).not.toBeNull();
    c.aArreter.set('lg-1');
    c.arreter(MED);
    expect(hospi.arreterLigne).not.toHaveBeenCalled();
    c.motifArret.set('fievre tombee');
    c.arreter(MED);
    expect(hospi.arreterLigne).toHaveBeenCalledWith('lg-1', { motif: 'fievre tombee' });
    expect(c.aArreter()).toBeNull();
  });
});
