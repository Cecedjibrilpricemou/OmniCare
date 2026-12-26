// PH1 : les actions sur un lot (sortie sans vente, quarantaine, rappel).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { LotStockView, RappelLotView } from '@baobaoheath/shared-types';

import { ActionsLotComponent } from './actions-lot.component';
import { PharmacienService } from '../../../../core/services/pharmacien.service';
import { I18nService } from '../../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const LOT: LotStockView = {
  id: 'lot-1', numeroLot: 'A123', quantite: 10, quantiteRecue: 20, datePeremption: null, prixAchatGnf: 1500,
  medicament: { id: 'm-1', libelle: 'Amoxicilline', categorie: 'MEDICAMENT' } as LotStockView['medicament'], quarantaine: null, rappeleLe: null,
};
const RAPPEL: RappelLotView = {
  lot: { id: 'lot-1', numeroLot: 'A123', medicament: 'Amoxicilline', quantite: 10, enQuarantaine: false },
  ventes: [{ idVente: 'v1', numero: 'VE-1', le: '2026-12-20T10:00:00.000Z', quantite: 2, patient: { prenom: 'Fanta', nom: 'Bah', joignable: true } }],
  nombrePatients: 1, ventesSansPatient: 0, dejaRappele: null,
};

function monter(lot: LotStockView = LOT) {
  const service = {
    declarerSortie: vi.fn(() => of({ success: true, data: { idLot: 'lot-1', quantiteSortie: 2, quantiteRestante: 8, valeurGnf: 3000 } })),
    mettreEnQuarantaine: vi.fn(() => of({ success: true })),
    leverQuarantaine: vi.fn(() => of({ success: true })),
    rappelDuLot: vi.fn(() => of({ success: true, data: RAPPEL })),
    fournisseurs: vi.fn(() => of({ success: true, data: [{ id: 'f-1', nom: 'Laborex', telephone: null, email: null, adresse: null, delaiPaiementJours: 30, actif: true }, { id: 'f-2', nom: 'Ancien', telephone: null, email: null, adresse: null, delaiPaiementJours: 0, actif: false }] })),
    creerRetourFournisseur: vi.fn(() => of({ success: true, data: {} })),
    lancerRappel: vi.fn(() => of({ success: true, data: { ...RAPPEL, dejaRappele: { le: '2026-12-26T10:00:00.000Z', message: 'Ne prenez plus ce produit', nombrePatients: 1 } } })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ActionsLotComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: service },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const f = TestBed.createComponent(ActionsLotComponent);
  f.componentRef.setInput('lot', lot);
  f.componentRef.setInput('unite', 'boite');
  const change = vi.fn();
  f.componentInstance.change.subscribe(change);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, service, change };
}

describe('actions sur un lot', () => {
  it('declare une sortie dans la limite du lot, avec un motif', () => {
    const { c, service, change } = monter();
    c.ouvrir('SORTIE');
    c.categorie.set('CASSE'); c.quantite.set(11); c.motif.set('flacon tombe');
    expect(c.sortieValide()).toBe(false);
    c.quantite.set(2);
    c.declarerSortie();
    expect(service.declarerSortie).toHaveBeenCalledWith('lot-1', { categorie: 'CASSE', quantite: 2, motif: 'flacon tombe' });
    expect(change).toHaveBeenCalled();
    expect(c.panneau()).toBeNull();
  });

  it('quarantaine avec motif ; un lot en quarantaine se leve, sauf s il est rappele', () => {
    const { c, service } = monter();
    c.ouvrir('QUARANTAINE'); c.motif.set('abc'); c.mettreEnQuarantaine();
    expect(service.mettreEnQuarantaine).not.toHaveBeenCalled();
    c.motif.set('boites abimees'); c.mettreEnQuarantaine();
    expect(service.mettreEnQuarantaine).toHaveBeenCalledWith('lot-1', 'boites abimees');

    const q = monter({ ...LOT, quarantaine: { depuis: '2026-12-26T10:00:00.000Z', motif: 'doute' } });
    expect(q.el.querySelector('[data-role="quarantaine"]')).not.toBeNull();
    (q.el.querySelector('[data-action="lever"]') as HTMLButtonElement).click();
    expect(q.service.leverQuarantaine).toHaveBeenCalledWith('lot-1');

    const r = monter({ ...LOT, quarantaine: { depuis: '2026-12-26T10:00:00.000Z', motif: 'Rappel' }, rappeleLe: '2026-12-26T10:00:00.000Z' });
    expect(r.el.querySelector('[data-action="lever"]')).toBeNull();
  });

  it('rappel : charge les ventes, puis envoie le message une fois', () => {
    const { c, f, el, service } = monter();
    c.ouvrir('RAPPEL');
    f.detectChanges();
    expect(service.rappelDuLot).toHaveBeenCalledWith('lot-1');
    expect(el.querySelectorAll('[data-role="vente"]').length).toBe(1);
    c.message.set('court'); c.lancerRappel();
    expect(service.lancerRappel).not.toHaveBeenCalled();
    c.message.set('Ne prenez plus ce produit'); c.lancerRappel();
    expect(service.lancerRappel).toHaveBeenCalledWith('lot-1', 'Ne prenez plus ce produit');
    f.detectChanges();
    expect(el.querySelector('[data-role="deja-rappele"]')).not.toBeNull();
  });

  it('PH4 : rend le lot a un fournisseur actif, dans la limite du lot', () => {
    const { c, service, change } = monter();
    c.ouvrir('RETOUR');
    expect(c.fournisseurs().map((f) => f.id)).toEqual(['f-1']);
    expect(c.idFournisseur()).toBe('f-1');
    c.quantite.set(3); c.motif.set('Boites abimees');
    c.rendre();
    expect(service.creerRetourFournisseur).toHaveBeenCalledWith({ idLot: 'lot-1', idFournisseur: 'f-1', quantite: 3, motif: 'Boites abimees' });
    expect(change).toHaveBeenCalled();
  });
});
