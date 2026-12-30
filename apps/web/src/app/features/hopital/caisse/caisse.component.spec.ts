// La caisse de l'etablissement (2026-12-02) : ouvrir, encaisser, remise
// plafonnee, annulation avec l'accord de l'administrateur, fermeture comptee.
// Lot 3b : la demande sur le telephone du patient, verifiee ou abandonnee.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { EncaissementVisiteView, FactureARendreView, FactureCaisseView, SessionCaisseCliniqueView } from '@baobaoheath/shared-types';

import { CaisseComponent } from './caisse.component';
import { CaisseCliniqueService } from '../../../core/services/caisse-clinique.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { PermissionsService } from '../../../core/services/permissions.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const SESSION: SessionCaisseCliniqueView = {
  id: 'sc-1', statut: 'OUVERTE', montantOuvertureGnf: 50000, ouverteLe: '2026-12-02T08:00:00.000Z', clotureeLe: null,
  totaux: { ESPECES: 100000, ORANGE_MONEY: 0, MTN_MOMO: 0 }, nombreEncaissements: 1, montantTheoriqueGnf: 150000, rendusGnf: 0,
  montantCompteGnf: null, ecartGnf: null, motifEcart: null,
};
const FACTURE: FactureCaisseView = {
  id: 'fv-1', numero: 'FV-2026-000001', statut: 'OUVERTE', totalGnf: 100000, remiseGnf: 0, payeGnf: 0, resteGnf: 100000, creeLe: '',
  lignes: [{ id: 'l-1', source: 'ACTE', libelle: 'Consultation', categorie: 'CONSULTATION', prixUnitaireGnf: 100000, quantite: 1, montantGnf: 100000, ajouteeLe: '', annulee: false, motifAnnulation: null }],
  numeroVisite: 'EP-1', patient: { prenom: 'Awa', nom: 'Diallo' }, motifRemise: null, encaissements: [],
  plafondRemisePourcent: 10, modesAcceptes: ['ESPECES', 'ORANGE_MONEY'], paiementTelephone: false, partAssureurGnf: 0, assurance: null,
  caution: null, avanceGnf: 0, aRendreGnf: 0, rendus: [],
};
const ENC: EncaissementVisiteView = {
  id: 'e-1', numero: 'RC-1', montantGnf: 100000, modePaiement: 'ESPECES', referenceTransaction: null, creeLe: '', caissier: 'X',
  annule: false, motifAnnulation: null, canal: 'GUICHET', statut: 'CONFIRME', numeroPayeur: null, estCaution: false,
};
const EN_ATTENTE: EncaissementVisiteView = { ...ENC, id: 'e-2', modePaiement: 'ORANGE_MONEY', canal: 'TELEPHONE', statut: 'EN_ATTENTE', numeroPayeur: '620000099' };

function monter(session: SessionCaisseCliniqueView | null = SESSION, facture: FactureCaisseView = FACTURE, aRendre: FactureARendreView[] = [], typeStructure = 'CLINIQUE') {
  const caisse = {
    aRendre: vi.fn(() => of({ success: true, data: aRendre })),
    rendre: vi.fn(() => of({ success: true, data: { ...facture, payeGnf: 300000, aRendreGnf: 0, rendus: [{ id: 'rd-1', numero: 'RD-1', montantGnf: 200000, creeLe: '', caissier: 'X' }] } })),
    ouvrirRecuRendu: vi.fn(),
    maCaisse: vi.fn(() => of({ success: true, data: session })),
    ouvrir: vi.fn(() => of({ success: true, data: SESSION })),
    cloturer: vi.fn(() => of({ success: true, data: { ...SESSION, statut: 'CLOTUREE' } })),
    factures: vi.fn(() => of({ success: true, data: [{ id: 'fv-1', numero: 'FV-2026-000001', numeroVisite: 'EP-1', patient: { prenom: 'Awa', nom: 'Diallo' }, totalGnf: 100000, remiseGnf: 0, payeGnf: 0, resteGnf: 100000, creeLe: '', partAssureurGnf: 0, cautionRestanteGnf: 0 }] })),
    facture: vi.fn(() => of({ success: true, data: facture })),
    encaisser: vi.fn(() => of({ success: true, data: { ...FACTURE, payeGnf: 100000, resteGnf: 0, encaissements: [ENC] } })),
    demanderTelephone: vi.fn(() => of({ success: true, data: { ...facture, encaissements: [EN_ATTENTE] } })),
    verifier: vi.fn(() => of({ success: true, data: { ...facture, payeGnf: 100000, resteGnf: 0, encaissements: [{ ...EN_ATTENTE, statut: 'CONFIRME' }] } })),
    abandonner: vi.fn(() => of({ success: true, data: { ...facture, encaissements: [{ ...EN_ATTENTE, statut: 'ECHOUE' }] } })),
    remise: vi.fn(() => of({ success: true, data: FACTURE })),
    annulerEncaissement: vi.fn(() => of({ success: true, data: FACTURE })),
    ouvrirRecu: vi.fn(),
    retirerAssurance: vi.fn(() => of({ success: true, data: { ...facture, partAssureurGnf: 0, assurance: null } })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: CaisseCliniqueService, useValue: caisse },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn(), info: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: PermissionsService, useValue: { peut: () => true, charger: () => undefined, typeStructure: signal(typeStructure) } },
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

  describe('lot 5 : la carte d assurance', () => {
    const ASSUREE: FactureCaisseView = {
      ...FACTURE, partAssureurGnf: 80000, resteGnf: 20000,
      assurance: { assureur: 'NSIA', numeroAssure: 'NSIA-001', tauxPourcent: 80, categoriesExclues: [], notes: ['Franchise de 0 GNF'] },
    };

    it('sans carte : le bouton ouvre la verification', () => {
      const { c, el, fixture } = monter();
      c.choisir('fv-1');
      fixture.detectChanges();
      (el.querySelector('[data-action="carte-assurance"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(el.querySelector('app-carte-assurance-caisse')).not.toBeNull();
    });

    it('2026-12-26 : au laboratoire autonome aussi, la carte d assurance', () => {
      const { c, el, fixture } = monter(SESSION, FACTURE, [], 'LABORATOIRE');
      c.choisir('fv-1');
      fixture.detectChanges();
      expect(el.querySelector('[data-action="carte-assurance"]')).not.toBeNull();
    });

    it('avec carte : la part de l assureur est deduite, et la carte se retire', () => {
      const { c, el, fixture, caisse } = monter(SESSION, ASSUREE);
      c.choisir('fv-1');
      fixture.detectChanges();
      expect(el.querySelector('[data-role="part-assureur"]')!.textContent).toContain('80');
      expect(el.querySelector('[data-role="assurance"]')!.textContent).toContain('NSIA');
      // On n'encaisse que la part du patient.
      expect(c.montant()).toBe(20000);
      c.retirerAssurance();
      expect(caisse.retirerAssurance).toHaveBeenCalledWith('fv-1');
      expect(c.facture()?.assurance).toBeNull();
    });
  });

  describe('lot 3b : la demande sur le telephone du patient', () => {
    const AVEC_TELEPHONE: FactureCaisseView = { ...FACTURE, paiementTelephone: true };

    it('sans la permission de la passerelle, seule la reference du SMS est proposee', () => {
      const { c, el, fixture } = monter();
      c.choisir('fv-1');
      c.mode.set('ORANGE_MONEY');
      fixture.detectChanges();
      expect(c.parTelephone()).toBe(false);
      expect(el.querySelector('[data-comment="telephone"]')).toBeNull();
      expect(el.querySelector('[data-role="reference"]')).not.toBeNull();
    });

    it('envoie la demande au numero du patient, sans rien compter', () => {
      const { c, caisse } = monter(SESSION, AVEC_TELEPHONE);
      c.choisir('fv-1');
      c.mode.set('ORANGE_MONEY');
      expect(c.parTelephone()).toBe(true);
      expect(c.peutEncaisser()).toBe(false);
      c.numeroPayeur.set('620 00 00 99');
      c.encaisser();
      expect(caisse.demanderTelephone).toHaveBeenCalledWith('fv-1', { montantGnf: 100000, modePaiement: 'ORANGE_MONEY', numero: '620000099' });
      expect(caisse.encaisser).not.toHaveBeenCalled();
      // Ce qui attend n'est pas redemande.
      expect(c.enAttenteGnf()).toBe(100000);
      expect(c.disponibleGnf()).toBe(0);
    });

    // Les paiements en mode demo (2026-12-30) : rien n'attend, c'est encaisse.
    it('confirme d emblee : « paiement encaisse », pas « demande envoyee »', () => {
      const { c, caisse } = monter(SESSION, AVEC_TELEPHONE);
      caisse.demanderTelephone.mockReturnValue(of({ success: true, data: { ...AVEC_TELEPHONE, payeGnf: 100000, resteGnf: 0, encaissements: [{ ...EN_ATTENTE, statut: 'CONFIRME' }] } }));
      const toastr = TestBed.inject(ToastrService) as unknown as { success: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };
      c.choisir('fv-1');
      c.mode.set('ORANGE_MONEY');
      c.numeroPayeur.set('620000099');
      c.encaisser();
      expect(toastr.success).toHaveBeenCalledWith('HOPITAL.CAISSE.ENCAISSE_OK');
      expect(toastr.info).not.toHaveBeenCalledWith('HOPITAL.CAISSE.DEMANDE_ENVOYEE');
    });

    it('il a deja paye : on revient a la reference du SMS', () => {
      const { c, caisse } = monter(SESSION, AVEC_TELEPHONE);
      c.choisir('fv-1');
      c.mode.set('ORANGE_MONEY');
      c.surTelephone.set(false);
      c.reference.set('MP2412.1530');
      c.encaisser();
      expect(caisse.encaisser).toHaveBeenCalledWith('fv-1', { montantGnf: 100000, modePaiement: 'ORANGE_MONEY', referenceTransaction: 'MP2412.1530' });
    });

    it('en attente : pas de recu ni d annulation, mais verifier et abandonner', () => {
      const { c, el, fixture } = monter(SESSION, { ...AVEC_TELEPHONE, encaissements: [EN_ATTENTE] });
      c.choisir('fv-1');
      fixture.detectChanges();
      const ligne = el.querySelector('[data-statut="EN_ATTENTE"]')!;
      expect(ligne.querySelector('[data-action="verifier-encaissement"]')).not.toBeNull();
      expect(ligne.querySelector('[data-action="abandonner-encaissement"]')).not.toBeNull();
      expect(ligne.querySelector('[data-action="annuler-encaissement"]')).toBeNull();
      expect(ligne.textContent).not.toContain('HOPITAL.CAISSE.RECU');
    });

    it('verifier : confirme, le recu est propose', () => {
      const { c, caisse } = monter(SESSION, { ...AVEC_TELEPHONE, encaissements: [EN_ATTENTE] });
      c.choisir('fv-1');
      c.verifier(EN_ATTENTE);
      expect(caisse.verifier).toHaveBeenCalledWith('e-2');
      expect(c.dernierRecu()).toBe('e-2');
      expect(c.facture()?.resteGnf).toBe(0);
    });

    it('abandonner : la demande tombe, le reste redevient disponible', () => {
      const { c, caisse } = monter(SESSION, { ...AVEC_TELEPHONE, encaissements: [EN_ATTENTE] });
      c.choisir('fv-1');
      c.abandonner(EN_ATTENTE);
      expect(caisse.abandonner).toHaveBeenCalledWith('e-2');
      expect(c.disponibleGnf()).toBe(100000);
    });
  });
});

describe('lot 7c : la caution et le rendu', () => {
  const HOSPITALISE: FactureCaisseView = { ...FACTURE, totalGnf: 0, resteGnf: 0, lignes: [], caution: { demandeeGnf: 500000, verseeGnf: 0, restanteGnf: 500000 } };

  it('une caution a verser : le montant propose est la caution, envoyee comme telle', () => {
    const { c, el, fixture, caisse } = monter(SESSION, HOSPITALISE);
    c.choisir('fv-1');
    fixture.detectChanges();
    expect(el.querySelector('[data-role="caution-reste"]')).not.toBeNull();
    expect(el.querySelector('[data-role="soldee"]')).toBeNull();
    expect(c.versCaution()).toBe(true);
    expect(c.montant()).toBe(500000);
    c.encaisser();
    expect(caisse.encaisser).toHaveBeenCalledWith('fv-1', { montantGnf: 500000, modePaiement: 'ESPECES', caution: true });
  });

  it('caution et facture a payer : le caissier choisit', () => {
    const { c, el, fixture } = monter(SESSION, { ...HOSPITALISE, totalGnf: 100000, resteGnf: 100000 });
    c.choisir('fv-1');
    fixture.detectChanges();
    (el.querySelector('[data-quoi="facture"]') as HTMLInputElement).click();
    expect(c.versCaution()).toBe(false);
    expect(c.montant()).toBe(100000);
  });

  it('la caution ne part pas sur le telephone du patient', () => {
    const { c } = monter(SESSION, { ...HOSPITALISE, paiementTelephone: true });
    c.choisir('fv-1');
    c.mode.set('ORANGE_MONEY');
    c.surTelephone.set(true);
    expect(c.parTelephone()).toBe(false);
  });

  it('le patient sorti a trop paye : on rend, puis on imprime le recu a signer', () => {
    const SORTI: FactureCaisseView = { ...FACTURE, totalGnf: 300000, payeGnf: 500000, resteGnf: 0, aRendreGnf: 200000 };
    const { c, el, fixture, caisse } = monter(SESSION, SORTI, [{ id: 'fv-1', numero: 'FV-2026-000001', numeroVisite: 'EP-1', patient: { prenom: 'Awa', nom: 'Diallo' }, aRendreGnf: 200000, sortieLe: null }]);
    expect(el.querySelector('[data-a-rendre="FV-2026-000001"]')).not.toBeNull();
    c.choisir('fv-1');
    fixture.detectChanges();
    expect(el.querySelector('[data-role="soldee"]')).toBeNull();
    (el.querySelector('[data-action="rendre"]') as HTMLButtonElement).click();
    expect(caisse.rendre).toHaveBeenCalledWith('fv-1');
    expect(c.dernierRendu()).toBe('rd-1');
    expect(caisse.aRendre).toHaveBeenCalledTimes(2);
    fixture.detectChanges();
    (el.querySelector('[data-action="imprimer-rendu"]') as HTMLButtonElement).click();
    expect(caisse.ouvrirRecuRendu).toHaveBeenCalledWith('rd-1');
  });

  it('caisse fermee : pas de rendu', () => {
    const { c, el, fixture } = monter(null, { ...FACTURE, resteGnf: 0, aRendreGnf: 200000 });
    c.choisir('fv-1');
    fixture.detectChanges();
    expect(el.querySelector('[data-action="rendre"]')).toBeNull();
  });
});
