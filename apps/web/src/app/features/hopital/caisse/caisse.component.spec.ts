// La caisse de l'etablissement (2026-12-02) : ouvrir, encaisser, remise
// plafonnee, annulation avec l'accord de l'administrateur, fermeture comptee.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { FactureCaisseView, SessionCaisseCliniqueView } from '@baobaoheath/shared-types';

import { CaisseComponent } from './caisse.component';
import { CaisseCliniqueService } from '../../../core/services/caisse-clinique.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const SESSION: SessionCaisseCliniqueView = {
  id: 'sc-1', statut: 'OUVERTE', montantOuvertureGnf: 50000, ouverteLe: '2026-12-02T08:00:00.000Z', clotureeLe: null,
  totaux: { ESPECES: 100000, ORANGE_MONEY: 0, MTN_MOMO: 0 }, nombreEncaissements: 1, montantTheoriqueGnf: 150000,
  montantCompteGnf: null, ecartGnf: null, motifEcart: null,
};
const FACTURE: FactureCaisseView = {
  id: 'fv-1', numero: 'FV-2026-000001', statut: 'OUVERTE', totalGnf: 100000, remiseGnf: 0, payeGnf: 0, resteGnf: 100000, creeLe: '',
  lignes: [{ id: 'l-1', source: 'ACTE', libelle: 'Consultation', categorie: 'CONSULTATION', prixUnitaireGnf: 100000, quantite: 1, montantGnf: 100000, ajouteeLe: '', annulee: false, motifAnnulation: null }],
  numeroVisite: 'EP-1', patient: { prenom: 'Awa', nom: 'Diallo' }, motifRemise: null, encaissements: [],
  plafondRemisePourcent: 10, modesAcceptes: ['ESPECES', 'ORANGE_MONEY'],
};

function monter(session: SessionCaisseCliniqueView | null = SESSION) {
  const caisse = {
    maCaisse: vi.fn(() => of({ success: true, data: session })),
    ouvrir: vi.fn(() => of({ success: true, data: SESSION })),
    cloturer: vi.fn(() => of({ success: true, data: { ...SESSION, statut: 'CLOTUREE' } })),
    factures: vi.fn(() => of({ success: true, data: [{ id: 'fv-1', numero: 'FV-2026-000001', numeroVisite: 'EP-1', patient: { prenom: 'Awa', nom: 'Diallo' }, totalGnf: 100000, remiseGnf: 0, payeGnf: 0, resteGnf: 100000, creeLe: '' }] })),
    facture: vi.fn(() => of({ success: true, data: FACTURE })),
    encaisser: vi.fn(() => of({ success: true, data: { ...FACTURE, payeGnf: 100000, resteGnf: 0, encaissements: [{ id: 'e-1', numero: 'RC-1', montantGnf: 100000, modePaiement: 'ESPECES', referenceTransaction: null, creeLe: '', caissier: 'X', annule: false, motifAnnulation: null }] } })),
    remise: vi.fn(() => of({ success: true, data: FACTURE })),
    annulerEncaissement: vi.fn(() => of({ success: true, data: FACTURE })),
    ouvrirRecu: vi.fn(),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: CaisseCliniqueService, useValue: caisse },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(CaisseComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, caisse };
}

describe('la caisse de l etablissement', () => {
  it('caisse fermee : on l ouvre avec un fond', () => {
    const { c, el, caisse } = monter(null);
    expect(el.querySelector('[data-action="ouvrir-caisse"]')).not.toBeNull();
    c.fond.set(25000);
    c.ouvrir();
    expect(caisse.ouvrir).toHaveBeenCalledWith({ montantOuvertureGnf: 25000 });
  });

  it('encaisse en especes le reste, puis propose le recu', () => {
    const { c, caisse } = monter();
    c.choisir('fv-1');
    expect(c.montant()).toBe(100000);
    c.encaisser();
    expect(caisse.encaisser).toHaveBeenCalledWith('fv-1', { montantGnf: 100000, modePaiement: 'ESPECES' });
    expect(c.dernierRecu()).toBe('e-1');
  });

  it('le mobile money exige la reference', () => {
    const { c } = monter();
    c.choisir('fv-1');
    c.mode.set('ORANGE_MONEY');
    expect(c.peutEncaisser()).toBe(false);
    c.reference.set('MP2412.1530');
    expect(c.peutEncaisser()).toBe(true);
  });

  it('une remise au-dela du plafond demande l accord de l administrateur', () => {
    const { c, caisse } = monter();
    c.choisir('fv-1');
    c.ouvrirRemise();
    c.remise.set(5000);
    c.motifRemise.set('patient indigent');
    expect(c.remiseAuDelaDuPlafond()).toBe(false);
    c.remise.set(20000);
    expect(c.peutRemettre()).toBe(false);
    c.accordTelephone.set('620000001');
    c.accordMotDePasse.set('secret');
    c.accorderRemise();
    expect(caisse.remise).toHaveBeenCalledWith('fv-1', { montantGnf: 20000, motif: 'patient indigent', autorisation: { telephone: '620000001', motDePasse: 'secret' } });
  });

  it('la fermeture avec un ecart exige un motif', () => {
    const { c, caisse } = monter();
    c.fermeture.set(true);
    c.compte.set(140000);
    expect(c.ecartPrevu()).toBe(-10000);
    c.fermer();
    expect(caisse.cloturer).not.toHaveBeenCalled();
    c.motifEcart.set('billet de 10 000 manquant');
    c.fermer();
    expect(caisse.cloturer).toHaveBeenCalledWith({ montantCompteGnf: 140000, motifEcart: 'billet de 10 000 manquant' });
  });
});
