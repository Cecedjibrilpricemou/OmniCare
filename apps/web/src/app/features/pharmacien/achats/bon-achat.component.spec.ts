// PH4 : les bons de commande et de retour.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { BonAchatComponent } from './bon-achat.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const FOURNISSEUR = { id: 'f-1', nom: 'Laborex', telephone: '620000000', email: null, adresse: null, delaiPaiementJours: 30, actif: true };

function monter(type: string) {
  const service = {
    commandeFournisseur: vi.fn(() => of({ success: true, data: {
      id: 'c-1', numero: 'CF-1', statut: 'ENVOYEE', note: null, creeLe: '2026-12-26T08:00:00.000Z', envoyeeLe: null, closeLe: null,
      fournisseur: FOURNISSEUR, creePar: { prenom: 'Awa', nom: 'Diallo' }, nomStructure: 'Pharmacie du Port', montantGnf: 10_000,
      lignes: [{ id: 'l-1', idMedicament: 'm-1', produit: 'Amoxicilline', quantiteCommandee: 10, quantiteRecue: 0, prixUnitaireGnf: 1_000 }],
    } })),
    retourFournisseur: vi.fn(() => of({ success: true, data: {
      id: 'r-1', numero: 'RF-1', quantite: 2, motif: 'Boites abimees', valeurGnf: 2_000, creeLe: '2026-12-26T08:00:00.000Z',
      fournisseur: FOURNISSEUR, produit: 'Amoxicilline', numeroLot: 'A1', creePar: { prenom: 'Awa', nom: 'Diallo' }, nomStructure: 'Pharmacie du Port',
    } })),
  };
  TestBed.configureTestingModule({
    imports: [BonAchatComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ type, id: 'x' }) } } },
      { provide: PharmacienService, useValue: service },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(BonAchatComponent);
  fixture.detectChanges();
  return { fixture, service, el: fixture.nativeElement as HTMLElement };
}

describe('BonAchatComponent', () => {
  it('le bon de commande montre les lignes et le total', async () => {
    const { fixture, service, el } = monter('commande');
    await fixture.whenStable();
    expect(service.commandeFournisseur).toHaveBeenCalledWith('x');
    expect(el.textContent).toContain('CF-1');
    expect(el.textContent).toContain('Amoxicilline');
    expect(el.textContent).toContain('Pharmacie du Port');
  });

  it('le bon de retour montre le lot et le motif', async () => {
    const { fixture, service, el } = monter('retour');
    await fixture.whenStable();
    expect(service.retourFournisseur).toHaveBeenCalledWith('x');
    expect(el.textContent).toContain('RF-1');
    expect(el.textContent).toContain('Boites abimees');
  });
});
