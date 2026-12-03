// La facture de la visite (2026-12-02) : lignes, total, ajout d'un acte,
// annulation motivee ; rien a modifier sur une visite annulee.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { FactureVisiteView } from '@baobaoheath/shared-types';

import { FactureVisiteComponent } from './facture-visite.component';
import { HopitalService } from '../../../core/services/hopital.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const FACTURE: FactureVisiteView = {
  id: 'fv-1', numero: 'FV-2026-000001', statut: 'OUVERTE', totalGnf: 90000, remiseGnf: 0, payeGnf: 40000, resteGnf: 50000, creeLe: '2026-12-02T10:00:00.000Z', partAssureurGnf: 0, assurance: null,
  lignes: [
    { id: 'l-1', source: 'ACTE', libelle: 'Consultation de médecine générale', categorie: 'CONSULTATION', prixUnitaireGnf: 50000, quantite: 1, montantGnf: 50000, ajouteeLe: '', annulee: false, motifAnnulation: null },
    { id: 'l-2', source: 'EXAMEN', libelle: 'NFS', categorie: 'EXAMEN', prixUnitaireGnf: 40000, quantite: 1, montantGnf: 40000, ajouteeLe: '', annulee: false, motifAnnulation: null },
    { id: 'l-3', source: 'EXAMEN', libelle: 'Glycémie', categorie: 'EXAMEN', prixUnitaireGnf: 0, quantite: 1, montantGnf: 0, ajouteeLe: '', annulee: false, motifAnnulation: null },
  ],
};

function monter(facture: FactureVisiteView | null = FACTURE, modifiable = true) {
  const hopital = {
    actesFacturables: vi.fn(() => of({ success: true, data: [{ id: 'a-2', libelle: 'Injection', categorie: 'SOIN', specialite: null, prixGnf: 5000 }] })),
    factureVisite: vi.fn(() => of({ success: true, data: facture })),
    ajouterActeFacture: vi.fn(() => of({ success: true, data: { ...FACTURE, totalGnf: 105000 } })),
    annulerLigneFacture: vi.fn(() => of({ success: true, data: FACTURE })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [FactureVisiteComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: HopitalService, useValue: hopital },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(FactureVisiteComponent);
  fixture.componentRef.setInput('idEpisode', 'ep-1');
  fixture.componentRef.setInput('modifiable', modifiable);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, hopital };
}

describe('facture de la visite', () => {
  it('montre les lignes, le total, et signale un examen sans prix', () => {
    const { el, hopital } = monter();
    expect(hopital.factureVisite).toHaveBeenCalledWith('ep-1');
    expect(el.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(el.querySelector('[data-role="total"]')!.textContent).toMatch(/90.000/);
    expect(el.textContent).toContain('HOPITAL.FACTURE.SANS_PRIX_AIDE');
  });

  it('montre ce qui est deja paye et ce qui reste', () => {
    const { el } = monter();
    expect(el.querySelector('[data-role="reste"]')!.textContent).toMatch(/50.000/);
  });

  it('sans rien de facture, le dit', () => {
    const { el } = monter(null);
    expect(el.querySelector('[data-role="vide"]')).not.toBeNull();
  });

  it('ajoute un acte avec sa quantite', () => {
    const { c, hopital } = monter();
    c.idActe.set('a-2');
    c.quantite.set(3);
    c.ajouter();
    expect(hopital.ajouterActeFacture).toHaveBeenCalledWith('ep-1', { idActe: 'a-2', quantite: 3 });
    expect(c.facture()!.totalGnf).toBe(105000);
  });

  it('annule une ligne seulement avec un motif', () => {
    const { c, hopital } = monter();
    c.demanderAnnulation(FACTURE.lignes[0]!);
    c.motif.set('x');
    c.confirmerAnnulation();
    expect(hopital.annulerLigneFacture).not.toHaveBeenCalled();
    c.motif.set('saisie en double');
    c.confirmerAnnulation();
    expect(hopital.annulerLigneFacture).toHaveBeenCalledWith('l-1', 'saisie en double');
  });

  it('une visite annulee se lit, ne se modifie plus', () => {
    const { el } = monter(FACTURE, false);
    expect(el.querySelector('[data-action="ajouter-acte"]')).toBeNull();
    expect(el.querySelector('[data-action="annuler-ligne"]')).toBeNull();
  });
});
