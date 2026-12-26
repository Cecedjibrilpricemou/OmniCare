// PH2 : la page d'inventaire.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { InventaireView, LigneInventaireView } from '@baobaoheath/shared-types';

import { InventaireComponent, lignesAEnvoyer } from './inventaire.component';
import { AuthService } from '../../../core/services/auth.service';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const ligne = (id: string, figee: number, comptee: number | null = null): LigneInventaireView => ({
  id, idLot: `lot-${id}`, produit: `Produit ${id}`, numeroLot: null, datePeremption: null, unite: 'boite',
  quantiteFigee: figee, quantiteComptee: comptee, ecart: comptee === null ? null : comptee - figee, motifEcart: null, valeurEcartGnf: null,
});
const OUVERT: InventaireView = {
  id: 'iv-1', numero: 'IV-1', libelle: 'Toute la pharmacie', statut: 'OUVERT', ouvertLe: '2026-12-26T08:00:00.000Z', ouvertPar: 'Aminata Diallo',
  closLe: null, closPar: null, lignes: 2, comptees: 0, ecarts: 0, valeurEcartsGnf: 0, detail: [ligne('a', 10), ligne('b', 4)],
};

function monter(role: string, ouvert: InventaireView | null) {
  const service = {
    inventaires: vi.fn(() => of({ success: true, data: { ouvert, historique: [] } })),
    getRayons: vi.fn(() => of({ success: true, data: [{ id: 'r-1', nom: 'Bebe', categorie: 'LAIT_INFANTILE', ordre: 0, produits: 3 }] })),
    ouvrirInventaire: vi.fn(() => of({ success: true, data: OUVERT })),
    compterInventaire: vi.fn(() => of({ success: true, data: OUVERT })),
    validerInventaire: vi.fn(() => of({ success: true, data: { ...OUVERT, statut: 'VALIDE' } })),
    annulerInventaire: vi.fn(() => of({ success: true, data: { ...OUVERT, statut: 'ANNULE' } })),
  };
  const toastr = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [InventaireComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: service },
      { provide: AuthService, useValue: { currentUser: signal({ roleOfficine: role }) } },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const f = TestBed.createComponent(InventaireComponent);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, service, toastr };
}

describe('inventaire : lignesAEnvoyer', () => {
  it('n envoie que ce qui change ; un ecart sans motif est signale', () => {
    const d = [ligne('a', 10), ligne('b', 4, 4), ligne('c', 2)];
    expect(lignesAEnvoyer(d, { a: { quantite: 8, motif: '' }, b: { quantite: 4, motif: '' }, c: { quantite: 2, motif: '' } })).toEqual({
      lignes: [{ idLigne: 'a', quantiteComptee: 8, motifEcart: '' }, { idLigne: 'c', quantiteComptee: 2 }], sansMotif: ['Produit a'],
    });
    expect(lignesAEnvoyer(d, { a: { quantite: 8, motif: ' casse ' } }).lignes).toEqual([{ idLigne: 'a', quantiteComptee: 8, motifEcart: 'casse' }]);
  });
});

describe('inventaire : la page', () => {
  it('sans feuille : le titulaire ouvre par rayon', () => {
    const { c, service } = monter('TITULAIRE', null);
    c.perimetre.set('RAYON'); c.ouvrir();
    expect(service.ouvrirInventaire).not.toHaveBeenCalled();
    c.valeur.set('r-1'); c.ouvrir();
    expect(service.ouvrirInventaire).toHaveBeenCalledWith({ perimetre: 'RAYON', valeur: 'r-1' });
  });

  it('le preparateur ne peut pas ouvrir', () => {
    const { el } = monter('PREPARATEUR', null);
    expect(el.querySelector('[data-role="ouvrir"]')).toBeNull();
    expect(el.querySelector('[data-role="aucun"]')).not.toBeNull();
  });

  it('compte, refuse un ecart sans motif, puis valide (titulaire seulement)', () => {
    const { c, el, service, toastr } = monter('TITULAIRE', OUVERT);
    expect(el.querySelectorAll('[data-role="ligne"]').length).toBe(2);
    c.saisies['a'] = { quantite: 9, motif: '' };
    c.enregistrer();
    expect(service.compterInventaire).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalled();
    c.saisies['a'] = { quantite: 9, motif: 'casse' };
    c.enregistrer();
    expect(service.compterInventaire).toHaveBeenCalledWith('iv-1', { lignes: [{ idLigne: 'a', quantiteComptee: 9, motifEcart: 'casse' }] });
    c.cloturer('VALIDER');
    expect(service.validerInventaire).toHaveBeenCalledWith('iv-1');

    const p = monter('PREPARATEUR', OUVERT);
    expect(p.el.querySelector('[data-action="valider"]')).toBeNull();
  });
});
