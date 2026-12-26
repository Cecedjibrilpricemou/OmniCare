// La consultation en ligne de la clinique, sur sa propre page (lot T7,
// 2026-12-14) : un interrupteur en haut, les consultations a cocher avec leur
// prix (ceux des tarifs), la duree d'une seance et la regle d'annulation.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ReglesTeleconsultationView } from '@baobaoheath/shared-types';

import { ReglagesTeleconsultationComponent } from './reglages-teleconsultation.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const REGLES: ReglesTeleconsultationView = {
  proposee: false, dureeMinutes: 20, ouverteNationalement: true,
  delaiAnnulationHeures: 2, remboursementTardifPourcent: 0,
  actes: [
    { id: 'a-1', libelle: 'Consultation de médecine générale', prixGnf: 50000, proposeEnLigne: false },
    { id: 'a-2', libelle: 'Consultation de spécialiste', prixGnf: 100000, proposeEnLigne: false },
  ],
};

function monter(regles: ReglesTeleconsultationView = REGLES) {
  const api = {
    get: vi.fn(() => of({ success: true, data: regles })),
    put: vi.fn((_url: string, _dto: unknown) => of({ success: true, data: regles })),
    patch: vi.fn((_url: string, dto: { prixGnf: number }) => of({ success: true, data: { id: 'a-1', prixGnf: dto.prixGnf } })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ReglagesTeleconsultationComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ReglagesTeleconsultationComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const cocher = (selecteur: string, valeur = true) => {
    const c = el.querySelector(selecteur) as HTMLInputElement;
    c.checked = valeur;
    c.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
  return { fixture, el, api, cocher };
}

describe('la page de la consultation en ligne de la clinique', () => {
  it('montre l interrupteur en haut, et chaque consultation avec son prix', () => {
    const { el } = monter();
    expect(el.querySelector('[data-role="proposee"]')).not.toBeNull();
    const lignes = Array.from(el.querySelectorAll('[data-acte]'));
    expect(lignes).toHaveLength(2);
    expect(el.textContent).toContain('Consultation de spécialiste');
    expect(el.querySelector('a[href$="tarifs"]')).not.toBeNull();
  });

  // 2026-12-26 : le prix se change ici, sans aller dans Tarifs.
  it('change le prix d une consultation sur place', () => {
    const { fixture, el, api } = monter();
    (el.querySelector('[data-modifier-prix="a-1"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    const enregistrer = () => el.querySelector('[data-action="enregistrer-prix-tele"]') as HTMLButtonElement;
    expect(enregistrer().disabled).toBe(true);

    fixture.componentInstance.prixSaisi.set(35000);
    fixture.detectChanges();
    enregistrer().click();
    fixture.detectChanges();

    expect(api.patch).toHaveBeenCalledWith('/admin-structure/tarifs/a-1', { prixGnf: 35000 });
    expect(el.querySelector('[data-prix-edition]')).toBeNull();
    expect(el.textContent).toContain('35,000');
  });

  it('refuse de proposer sans consultation cochee', () => {
    const { el, cocher } = monter();
    cocher('[data-role="proposee"]');
    const bouton = el.querySelector('[data-action="enregistrer-tele"]') as HTMLButtonElement;
    expect(bouton.disabled).toBe(true);
    expect(el.querySelector('[data-role="erreur-consultations"]')).not.toBeNull();
  });

  it('enregistre les consultations cochees, la duree et la regle d annulation', () => {
    const { el, api, cocher, fixture } = monter();
    cocher('[data-role="proposee"]');
    cocher('[data-acte="a-1"]');
    cocher('[data-acte="a-2"]');
    const bouton = el.querySelector('[data-action="enregistrer-tele"]') as HTMLButtonElement;
    fixture.detectChanges();
    expect(bouton.disabled).toBe(false);
    bouton.click();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/teleconsultation', {
      proposee: true, idsActesEnLigne: ['a-1', 'a-2'], dureeMinutes: 20, delaiAnnulationHeures: 2, remboursementTardifPourcent: 0,
    });
  });

  it('reprend les consultations deja cochees, et en decoche une', () => {
    const { el, api, cocher } = monter({
      ...REGLES, proposee: true,
      actes: REGLES.actes.map((a) => ({ ...a, proposeEnLigne: true })),
    });
    expect((el.querySelector('[data-acte="a-2"]') as HTMLInputElement).checked).toBe(true);
    cocher('[data-acte="a-2"]', false);
    (el.querySelector('[data-action="enregistrer-tele"]') as HTMLButtonElement).click();
    expect(api.put).toHaveBeenCalledWith('/admin-structure/teleconsultation', expect.objectContaining({ idsActesEnLigne: ['a-1'] }));
  });

  // Lot T6 : la regle d'annulation, 2 h et 0 % par defaut, reglable.
  it('regle d annulation : bornes verifiees, valeurs envoyees', async () => {
    const { el, fixture, api } = monter();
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
