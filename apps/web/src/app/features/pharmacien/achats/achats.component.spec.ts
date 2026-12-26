// PH4 : la page des achats.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { CommandeFournisseurView, FournisseurView } from '@baobaoheath/shared-types';

import { AchatsComponent, lignesRecues } from './achats.component';
import { AuthService } from '../../../core/services/auth.service';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const FOURNISSEUR: FournisseurView = { id: 'f-1', nom: 'Laborex', telephone: null, email: null, adresse: null, delaiPaiementJours: 30, actif: true };
const COMMANDE: CommandeFournisseurView = {
  id: 'c-1', numero: 'CF-1', statut: 'ENVOYEE', note: null, creeLe: '2026-12-26T08:00:00.000Z', envoyeeLe: null, closeLe: null,
  fournisseur: FOURNISSEUR, creePar: { prenom: 'A', nom: 'B' }, nomStructure: 'Pharmacie du Port', montantGnf: 10_000,
  lignes: [
    { id: 'l-1', idMedicament: 'm-1', produit: 'Amoxicilline', quantiteCommandee: 10, quantiteRecue: 4, prixUnitaireGnf: 1_000 },
    { id: 'l-2', idMedicament: 'm-2', produit: 'Paracetamol', quantiteCommandee: 5, quantiteRecue: 5, prixUnitaireGnf: 500 },
  ],
};

function monter(role = 'TITULAIRE') {
  const service = {
    fournisseurs: vi.fn(() => of({ success: true, data: [FOURNISSEUR] })),
    commandesFournisseur: vi.fn(() => of({ success: true, data: [COMMANDE] })),
    retoursFournisseur: vi.fn(() => of({ success: true, data: [] })),
    suggestionCommande: vi.fn(() => of({ success: true, data: [{ idMedicament: 'm-1', produit: 'Amoxicilline', unite: 'boite', quantite: 2, seuilAlerte: 10, quantiteProposee: 18, dernierPrixGnf: 1_200, dernierFournisseur: 'Laborex' }] })),
    creerCommandeFournisseur: vi.fn(() => of({ success: true, data: { ...COMMANDE, id: 'c-2', statut: 'BROUILLON' } })),
    recevoirCommandeFournisseur: vi.fn(() => of({ success: true, data: { ...COMMANDE, statut: 'RECUE' } })),
    comparerPrix: vi.fn(() => of({ success: true, data: [] })),
    actionCommandeFournisseur: vi.fn(() => of({ success: true, data: COMMANDE })),
  };
  TestBed.configureTestingModule({
    imports: [AchatsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: PharmacienService, useValue: service },
      { provide: AuthService, useValue: { currentUser: signal({ roleOfficine: role }) } },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(AchatsComponent);
  fixture.detectChanges();
  return { fixture, comp: fixture.componentInstance, service, el: fixture.nativeElement as HTMLElement };
}

describe('AchatsComponent', () => {
  it('lignesRecues ne garde que les quantites livrees, avec lot et peremption', () => {
    const l = lignesRecues(COMMANDE.lignes, {
      'l-1': { quantite: 3, numeroLot: ' A1 ', datePeremption: '2028-01-01', prix: 1_000 },
      'l-2': { quantite: 0, numeroLot: '', datePeremption: '', prix: null },
    });
    expect(l).toEqual([{ idLigne: 'l-1', quantite: 3, numeroLot: 'A1', datePeremption: '2028-01-01', prixAchatGnf: 1_000 }]);
  });

  it('prepare depuis le seuil, avec le fournisseur habituel, puis cree la commande', () => {
    const { comp, service } = monter();
    comp.preparer();
    expect(comp.brouillon()).toEqual([{ idMedicament: 'm-1', produit: 'Amoxicilline', quantite: 18, prix: 1_200, garder: true }]);
    expect(comp.idFournisseur()).toBe('f-1');
    comp.creerCommande();
    expect(service.creerCommandeFournisseur).toHaveBeenCalledWith({ idFournisseur: 'f-1', lignes: [{ idMedicament: 'm-1', quantite: 18, prixUnitaireGnf: 1_200 }] });
    expect(comp.commandes()[0]?.id).toBe('c-2');
  });

  it('la reception propose le reste de chaque ligne non soldee', () => {
    const { comp, service } = monter();
    comp.ouvrirReception(COMMANDE);
    expect(Object.keys(comp.saisies())).toEqual(['l-1']);
    expect(comp.saisies()['l-1']?.quantite).toBe(6);
    comp.recevoir(COMMANDE);
    expect(service.recevoirCommandeFournisseur).toHaveBeenCalledWith('c-1', expect.objectContaining({ lignes: [{ idLigne: 'l-1', quantite: 6, prixAchatGnf: 1_000 }] }));
    expect(comp.commandes()[0]?.statut).toBe('RECUE');
  });

  it('l adjoint ne voit pas le bouton de reception', async () => {
    const { fixture, el } = monter('ADJOINT');
    await fixture.whenStable();
    expect(el.querySelector('[data-action="recevoir"]')).toBeNull();
    expect(el.textContent).toContain('CF-1');
  });
});
