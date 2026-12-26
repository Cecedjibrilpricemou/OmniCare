// R5 : la page des comptes de la pharmacie.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { DettesFournisseursView, ResultatMoisView } from '@baobaoheath/shared-types';

import { ComptesComponent, moisCourant, montantSaisi } from './comptes.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const DETTES: DettesFournisseursView = {
  totalGnf: 150_000, echuGnf: 100_000,
  fournisseurs: [{
    idFournisseur: 'f-1', nom: 'Laborex', delaiPaiementJours: 30, facturesGnf: 150_000, payeGnf: 0, retoursGnf: 0, soldeGnf: 150_000, echuGnf: 100_000,
    factures: [
      { idApprovisionnement: 'a1', numero: 'AP-1', numeroFacture: 'F-1', dateFacture: '2026-10-01T00:00:00.000Z', echeance: '2026-10-31T00:00:00.000Z', montantGnf: 100_000, resteGnf: 100_000, echue: true },
      { idApprovisionnement: 'a2', numero: 'AP-2', numeroFacture: null, dateFacture: '2026-12-10T00:00:00.000Z', echeance: '2027-01-09T00:00:00.000Z', montantGnf: 50_000, resteGnf: 50_000, echue: false },
    ],
    paiements: [],
  }],
};
const RESULTAT: ResultatMoisView = {
  mois: '2026-11', ventesGnf: 50_000, remboursementsGnf: 5_000, chiffreAffairesGnf: 45_000, coutAchatsVendusGnf: 12_000, margeBruteGnf: 33_000,
  depensesGnf: 12_000, depensesParCategorie: [{ categorie: 'LOYER', montantGnf: 12_000 }], resultatGnf: 21_000, achatsGnf: 0, paiementsFournisseursGnf: 0,
  lotsSansPrix: 0, cloture: null, derniereReouverture: null, peutCloturer: true,
};

function monter() {
  const service = {
    dettesFournisseurs: vi.fn(() => of({ success: true, data: DETTES })),
    payerFournisseur: vi.fn(() => of({ success: true, data: DETTES.fournisseurs[0] })),
    depensesDuMois: vi.fn(() => of({ success: true, data: { mois: '2026-12', cloture: false, totalGnf: 0, depenses: [], programmees: [] } })),
    creerDepense: vi.fn(() => of({ success: true, data: {} })),
    creerDepenseProgrammee: vi.fn(() => of({ success: true, data: {} })),
    resultatDuMois: vi.fn(() => of({ success: true, data: RESULTAT })),
    actionMois: vi.fn(() => of({ success: true, data: { ...RESULTAT, peutCloturer: false, cloture: { closLe: '2026-12-26T10:00:00.000Z', par: 'A B' } } })),
  };
  const toastr = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    imports: [ComptesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ComptesComponent);
  fixture.detectChanges();
  return { fixture, comp: fixture.componentInstance, service, toastr, el: fixture.nativeElement as HTMLElement };
}

describe('ComptesComponent', () => {
  it('montantSaisi accepte les espaces et refuse le reste', () => {
    expect(montantSaisi('1 500 000')).toBe(1_500_000);
    expect(montantSaisi('0')).toBeNull();
    expect(montantSaisi('12,5')).toBeNull();
    expect(moisCourant(new Date('2026-12-26T10:00:00Z'))).toBe('2026-12');
  });

  it('montre les dettes, l\'echu en premier', () => {
    const { el } = monter();
    expect(el.textContent).toContain('Laborex');
    expect(el.querySelectorAll('tr.echue').length).toBe(1);
  });

  it('regle une facture avec son reste propose', () => {
    const { comp, service, toastr } = monter();
    comp.preparerReglement(DETTES.fournisseurs[0]!, 'a2');
    expect(comp.reglement()?.montant).toBe('50000');
    comp.champReglement('mode', 'VIREMENT');
    comp.regler();
    expect(service.payerFournisseur).toHaveBeenCalledWith({ idFournisseur: 'f-1', idApprovisionnement: 'a2', montantGnf: 50_000, mode: 'VIREMENT' });
    expect(toastr.success).toHaveBeenCalledWith('COMPTES.REGLEMENT_OK');
    expect(comp.reglement()).toBeNull();
  });

  it('refuse une depense sans libelle', () => {
    const { comp, service, toastr } = monter();
    comp.ouvrir('DEPENSES');
    comp.champNouvelle('montant', '20000');
    comp.ajouterDepense();
    expect(service.creerDepense).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalledWith('COMPTES.DEPENSE_INCOMPLETE');
  });

  it('le resultat se lit et le mois se cloture', () => {
    const { comp, service, fixture, el } = monter();
    comp.ouvrir('RESULTAT');
    fixture.detectChanges();
    expect(service.resultatDuMois).toHaveBeenCalled();
    expect(el.textContent).toContain('21');
    comp.cloturer();
    expect(service.actionMois).toHaveBeenCalledWith(comp.mois(), 'cloturer');
    expect(comp.resultat()?.peutCloturer).toBe(false);
  });

  it('rouvrir demande un motif', () => {
    const { comp, service, toastr } = monter();
    comp.motifReouverture.set('oui');
    comp.rouvrir();
    expect(service.actionMois).not.toHaveBeenCalled();
    expect(toastr.error).toHaveBeenCalledWith('COMPTES.MOTIF_REQUIS');
  });
});
