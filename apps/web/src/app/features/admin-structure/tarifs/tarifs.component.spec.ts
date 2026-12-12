// Les prix et les regles de caisse de l'etablissement (2026-12-02).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ActeTarifeView } from '@baobaoheath/shared-types';

import { TarifsComponent } from './tarifs.component';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const ACTES: ActeTarifeView[] = [
  { id: 'a-1', libelle: 'Consultation de médecine générale', categorie: 'CONSULTATION', specialite: null, prixGnf: 50000, actif: true, modifieLe: '2026-12-02T10:00:00.000Z' },
  { id: 'a-2', libelle: 'Pansement simple', categorie: 'SOIN', specialite: null, prixGnf: 15000, actif: true, modifieLe: '2026-12-02T10:00:00.000Z' },
];

/** Lot T2 : les reglages de la consultation en ligne de la clinique. */
const REGLES_TELE = {
  proposee: false, idActe: null, dureeMinutes: 20, ouverteNationalement: true,
  delaiAnnulationHeures: 2, remboursementTardifPourcent: 0,
  actes: [{ id: 'a-1', libelle: 'Consultation de médecine générale', prixGnf: 50000 }],
};

function monter(role = 'ADMIN_STRUCTURE') {
  const api = {
    get: vi.fn((url: string) => of({ success: true, data: url.endsWith('regles-caisse')
      ? { paiementAvantConsultation: true, modesAcceptes: ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'], plafondRemisePourcent: 0, cautionHospitalisationGnf: 0 }
      : url.endsWith('/teleconsultation') ? REGLES_TELE : ACTES })),
    post: vi.fn((_url: string, dto: Record<string, unknown>) => of({ success: true, data: { ...dto, id: 'a-3', actif: true, modifieLe: '' } })),
    patch: vi.fn((url: string, dto: Record<string, unknown>) => of({ success: true, data: { ...ACTES[0], ...dto } })),
    put: vi.fn((_url: string, dto: unknown) => of({ success: true, data: dto })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [TarifsComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: AuthService, useValue: { currentUser: signal({ role }) } },
    ],
  });
  const fixture = TestBed.createComponent(TarifsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('tarifs et paiement', () => {
  it('range les actes par categorie', () => {
    const { el, fixture } = monter();
    fixture.detectChanges();
    expect(el.querySelectorAll('.bb-tarifs__categorie')).toHaveLength(2);
    expect(el.querySelector('[data-acte="Pansement simple"]')).not.toBeNull();
  });

  it('ajoute un acte avec sa categorie, sa specialite et son prix', () => {
    const { c, api } = monter();
    c.nouvelleCategorie.set('CONSULTATION');
    c.nouveauLibelle.set('Consultation cardiologue');
    c.nouvelleSpecialite.set('CARDIOLOGIE');
    c.nouveauPrix.set(150000);
    c.ajouter();
    expect(api.post).toHaveBeenCalledWith('/admin-structure/tarifs', {
      libelle: 'Consultation cardiologue', categorie: 'CONSULTATION', specialite: 'CARDIOLOGIE', prixGnf: 150000,
    });
    expect(c.actes().map((a) => a.id)).toContain('a-3');
  });

  it('refuse un acte sans prix, et propose les actes courants non encore declares', () => {
    const { c } = monter();
    c.nouveauLibelle.set('Injection');
    c.nouveauPrix.set(0);
    expect(c.peutAjouter()).toBe(false);
    c.nouvelleCategorie.set('SOIN');
    expect(c.suggestions()).toContain('Injection');
    expect(c.suggestions()).not.toContain('Pansement simple');
  });

  it('change un prix, desactive un acte', () => {
    const { c, api } = monter();
    const acte = c.actes()[0]!;
    acte.prixSaisi = 60000;
    expect(c.prixChange(acte)).toBe(true);
    c.enregistrerPrix(acte);
    expect(api.patch).toHaveBeenCalledWith('/admin-structure/tarifs/a-1', { prixGnf: 60000 });
    c.basculerActif(c.actes()[0]!);
    expect(api.patch).toHaveBeenLastCalledWith('/admin-structure/tarifs/a-1', { actif: false });
  });

  it('enregistre les regles ; jamais sans mode de paiement', () => {
    const { c, api } = monter();
    c.paiementAvant.set(false);
    c.basculerMode('MTN_MOMO', false);
    c.plafondRemise.set(10);
    c.caution.set(500000);
    c.enregistrerRegles();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/regles-caisse', {
      paiementAvantConsultation: false, modesAcceptes: ['ESPECES', 'ORANGE_MONEY'], plafondRemisePourcent: 10, cautionHospitalisationGnf: 500000,
    });
    // Lot 7c : une caution negative ou a virgule ne s'enregistre pas.
    c.caution.set(-1);
    expect(c.reglesValides()).toBe(false);
    c.caution.set(0);
    c.basculerMode('ESPECES', false);
    c.basculerMode('ORANGE_MONEY', false);
    expect(c.reglesValides()).toBe(false);
  });
});

// Lot T2 (2026-12-11) : la consultation en ligne, reglee par le responsable seul.
describe('la consultation en ligne de la clinique', () => {
  it('le responsable voit le reglage', () => {
    const { el, fixture } = monter('ADMIN_STRUCTURE');
    fixture.detectChanges();
    expect(el.querySelector('app-reglages-teleconsultation')).not.toBeNull();
    expect(el.querySelector('[data-role="proposee"]')).not.toBeNull();
  });

  it('un metier qui gere les tarifs par delegation ne le voit pas', () => {
    const { el, fixture, api } = monter('AGENT_ACCUEIL');
    fixture.detectChanges();
    expect(el.querySelector('app-reglages-teleconsultation')).toBeNull();
    expect(api.get).not.toHaveBeenCalledWith('/admin-structure/teleconsultation');
  });

  it('refuse de proposer sans acte, puis enregistre l acte et la duree', () => {
    const { el, fixture, api } = monter('ADMIN_STRUCTURE');
    fixture.detectChanges();
    const case_ = el.querySelector('[data-role="proposee"]') as HTMLInputElement;
    case_.checked = true;
    case_.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const bouton = el.querySelector('[data-action="enregistrer-tele"]') as HTMLButtonElement;
    expect(bouton.disabled).toBe(true);

    const select = el.querySelector('[data-role="acte"]') as HTMLSelectElement;
    select.selectedIndex = 1;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(bouton.disabled).toBe(false);
    bouton.click();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/teleconsultation', {
      proposee: true, idActe: 'a-1', dureeMinutes: 20, delaiAnnulationHeures: 2, remboursementTardifPourcent: 0,
    });
  });

  // Lot T6 : la regle d'annulation, 2 h et 0 % par defaut, reglable.
  it('regle d annulation : bornes verifiees, valeurs envoyees', async () => {
    const { el, fixture, api } = monter('ADMIN_STRUCTURE');
    fixture.detectChanges();
    await fixture.whenStable();
    const bouton = el.querySelector('[data-action="enregistrer-tele"]') as HTMLButtonElement;
    const delai = el.querySelector('[data-role="delai"]') as HTMLInputElement;
    const pourcent = el.querySelector('[data-role="pourcent"]') as HTMLInputElement;
    expect(delai.value).toBe('2');
    expect(pourcent.value).toBe('0');

    delai.value = '80'; delai.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(bouton.disabled).toBe(true);

    delai.value = '6'; delai.dispatchEvent(new Event('input'));
    pourcent.value = '25'; pourcent.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(bouton.disabled).toBe(false);
    bouton.click();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/teleconsultation', expect.objectContaining({ delaiAnnulationHeures: 6, remboursementTardifPourcent: 25 }));
  });
});
