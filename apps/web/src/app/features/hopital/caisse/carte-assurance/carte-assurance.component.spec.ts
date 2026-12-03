// La carte d'assurance a la caisse (lot 5a, 2026-12-03) : verifier, comparer
// la photo quand la fiche en porte une, appliquer ; un refus porte son motif.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { CarteAssuranceVerifieeView, FactureCaisseView } from '@baobaoheath/shared-types';

import { CarteAssuranceCaisseComponent } from './carte-assurance.component';
import { CaisseCliniqueService } from '../../../../core/services/caisse-clinique.service';
import { I18nService } from '../../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const FACTURE = { id: 'fv-1', patient: { prenom: 'Awa', nom: 'Diallo' } } as FactureCaisseView;
const CARTE: CarteAssuranceVerifieeView = {
  jetonCarte: 'I'.repeat(43), typeCouverture: 'INDIVIDUELLE', numeroPolice: 'NSIA-001', numeroAdherent: 'NSIA-001', nomRegime: null,
  tauxBasePourcent: 80, garanties: [], dateEffet: '2026-01-01T00:00:00.000Z', dateFin: '2026-12-31T00:00:00.000Z', statut: 'ACTIF',
  assureur: { id: 'as-1', nom: 'NSIA', code: 'NS' }, souscripteur: null, beneficiaire: { prenom: 'Awa', nom: 'Diallo' },
  photoDisponible: false, idControle: 'ce-1', photoAComparer: false, eligible: true, motif: null,
  patient: { id: 'p-1', prenom: 'Awa', nom: 'Diallo' },
};

function monter(carte: CarteAssuranceVerifieeView = CARTE) {
  const caisse = {
    verifierCarte: vi.fn(() => of({ success: true, data: carte })),
    photoCarte: vi.fn(() => of(new Blob(['x'], { type: 'image/jpeg' }))),
    appliquerAssurance: vi.fn(() => of({ success: true, data: { ...FACTURE, partAssureurGnf: 80000 } })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CarteAssuranceCaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: CaisseCliniqueService, useValue: caisse },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(CarteAssuranceCaisseComponent);
  fixture.componentRef.setInput('facture', FACTURE);
  fixture.detectChanges();
  const appliquee = vi.fn();
  fixture.componentInstance.appliquee.subscribe(appliquee);
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, caisse, appliquee };
}

describe('la carte d assurance a la caisse', () => {
  beforeAll(() => {
    // jsdom ne fabrique pas d'URL d'objet.
    URL.createObjectURL = vi.fn(() => 'blob:photo');
    URL.revokeObjectURL = vi.fn();
  });

  it('verifie la carte, puis l applique a la facture', () => {
    const { c, el, fixture, caisse, appliquee } = monter();
    c.jeton.set('I'.repeat(43));
    c.verifier();
    fixture.detectChanges();
    expect(caisse.verifierCarte).toHaveBeenCalledWith('I'.repeat(43));
    expect(el.querySelector('[data-role="carte"]')!.textContent).toContain('NSIA');
    c.appliquer();
    expect(caisse.appliquerAssurance).toHaveBeenCalledWith('fv-1', { jetonCarte: 'I'.repeat(43) });
    expect(appliquee).toHaveBeenCalledWith(expect.objectContaining({ partAssureurGnf: 80000 }));
    // Le formulaire revient a zero.
    expect(c.carte()).toBeNull();
  });

  it('une photo sur la fiche : rien sans l avoir comparee', () => {
    const { c, fixture, caisse } = monter({ ...CARTE, photoDisponible: true, photoAComparer: true });
    c.jeton.set('I'.repeat(43));
    c.verifier();
    fixture.detectChanges();
    expect(caisse.photoCarte).toHaveBeenCalled();
    expect(c.peutAppliquer()).toBe(false);
    c.photoComparee.set(true);
    c.appliquer();
    expect(caisse.appliquerAssurance).toHaveBeenCalledWith('fv-1', { jetonCarte: 'I'.repeat(43), photoComparee: true });
  });

  it('une carte refusee montre son motif et ne s applique pas', () => {
    const { c, el, fixture, caisse } = monter({ ...CARTE, eligible: false, motif: "L'assureur NSIA n'a pas de convention avec votre etablissement" });
    c.jeton.set('I'.repeat(43));
    c.verifier();
    fixture.detectChanges();
    expect(el.querySelector('[data-role="refus"]')!.textContent).toContain('pas de convention');
    expect(el.querySelector('[data-action="appliquer-carte"]')).toBeNull();
    c.appliquer();
    expect(caisse.appliquerAssurance).not.toHaveBeenCalled();
  });
});
