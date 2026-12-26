// « Scanner la facture » dans l'approvisionnement.
//
// Ce que ce fichier tient :
//   - la lecture remplit le formulaire (en-tete, lignes, justificatif) ;
//   - une ligne douteuse bloque l'enregistrement tant que la relecture n'est
//     pas confirmee ; rien n'entre en stock a la lecture ;
//   - l'enregistrement envoie la facture scannee comme justificatif ;
//   - un echec de lecture ne touche pas au formulaire.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { LectureFactureView } from '@baobaoheath/shared-types';

import { ApprovisionnementsComponent } from './approvisionnements.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const LECTURE: LectureFactureView = {
  moteur: 'LOCAL',
  fournisseur: 'PHARMA-DISTRIB SARL',
  numeroFacture: 'FA-2026-0412',
  dateFacture: '2026-11-18',
  justificatif: 'facture:0f8fad5b-d9cb-469f-a165-70867728950e.png',
  avertissements: [],
  lignes: [
    { libelleLu: 'Amoxicilline 500 mg gélule B/12', idMedicament: 'amox500', quantite: 20, numeroLot: 'AM24K7', datePeremption: '2030-03-31', prixAchatGnf: 12500, doutes: [] },
    { libelleLu: 'Paracetamo1 500mg', idMedicament: 'para500', quantite: 50, numeroLot: null, datePeremption: null, prixAchatGnf: 1200, doutes: ['QUANTITE', 'PEREMPTION'] },
  ],
};

function monter(lecture: LectureFactureView = LECTURE) {
  const service = {
    getApprovisionnements: vi.fn(() => of({ success: true, data: [
      { id: 'ap-1', numero: 'AP-1', fournisseur: 'X', dateFacture: '2026-11-01', justificatifUrl: 'facture:0f8fad5b-d9cb-469f-a165-70867728950e.pdf', montantTotalGnf: 1000, creeLe: '2026-11-01', saisiPar: { id: 'u', prenom: 'A', nom: 'B' }, lots: [] },
      { id: 'ap-2', numero: 'AP-2', fournisseur: 'Y', dateFacture: '2026-11-01', justificatifUrl: null, montantTotalGnf: 1000, creeLe: '2026-11-01', saisiPar: { id: 'u', prenom: 'A', nom: 'B' }, lots: [] },
    ] })),
    fournisseurs: vi.fn(() => of({ success: true, data: [] })),
    getMedicaments: vi.fn(() => of({ success: true, data: [
      { id: 'amox500', libelle: 'Amoxicilline 500 mg', dci: 'amoxicilline' },
      { id: 'para500', libelle: 'Paracétamol 500 mg', dci: 'paracétamol' },
    ] })),
    lireFacture: vi.fn(() => of({ success: true, data: lecture })),
    enregistrerApprovisionnement: vi.fn(() => of({ success: true, data: { numero: 'AP-3' } })),
    factureApprovisionnement: vi.fn(() => of(new Blob(['%PDF']))),
    creerProduitOfficine: vi.fn((dto: { libelle: string }) => of({ success: true, data: { id: 'nouveau', libelle: dto.libelle } })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ApprovisionnementsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      provideRouter([]),
      { provide: PharmacienService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ApprovisionnementsComponent);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  c.formulaireOuvert.set(true);
  fixture.detectChanges();
  return { fixture, c, el: fixture.nativeElement as HTMLElement, service, toastr };
}

/** Comme si le titulaire avait choisi un fichier. */
function choisir(c: ApprovisionnementsComponent) {
  const fichier = new File(['x'], 'facture.png', { type: 'image/png' });
  const champ = { files: [fichier], value: 'C:\\fakepath\\facture.png' };
  c.lireFacture({ target: champ } as unknown as Event);
  return { fichier, champ };
}

describe('scanner la facture', () => {
  it('remplit le formulaire et vide le champ fichier', () => {
    const { c, service } = monter();
    const { fichier, champ } = choisir(c);
    expect(service.lireFacture).toHaveBeenCalledWith(fichier);
    expect(champ.value).toBe('');
    expect(c.fournisseur()).toBe('PHARMA-DISTRIB SARL');
    expect(c.dateFacture()).toBe('2026-11-18');
    expect(c.numeroFacture()).toBe('FA-2026-0412');
    expect(c.factureScannee()).toBe(true);
    expect(c.lignes().map((l) => [l.idMedicament(), l.quantite(), l.prixAchatGnf()])).toEqual([['amox500', 20, 12500], ['para500', 50, 1200]]);
    expect(service.enregistrerApprovisionnement).not.toHaveBeenCalled();
  });

  it("signale la ligne douteuse et dit ce qui a ete lu", async () => {
    const { c, el, fixture } = monter();
    choisir(c);
    await fixture.whenStable();
    const douteuses = el.querySelectorAll('.bb-appro__ligne--douteuse');
    expect(douteuses).toHaveLength(1);
    expect(douteuses[0]!.textContent).toContain('Paracetamo1 500mg');
    expect(douteuses[0]!.textContent).toContain('PHARMACIEN.APPRO.SCAN_DOUTE_QUANTITE');
    expect(douteuses[0]!.textContent).toContain('PHARMACIEN.APPRO.SCAN_DOUTE_PEREMPTION');
  });

  it("une ligne douteuse bloque l'enregistrement tant que la relecture n'est pas confirmee", () => {
    const { c, service } = monter();
    choisir(c);
    expect(c.lignesADouter()).toBe(1);
    expect(c.peutEnregistrer()).toBe(false);
    c.enregistrer();
    expect(service.enregistrerApprovisionnement).not.toHaveBeenCalled();
    c.relu.set(true);
    expect(c.peutEnregistrer()).toBe(true);
  });

  it('enregistre avec la facture scannee comme justificatif', () => {
    const { c, service } = monter();
    choisir(c);
    c.relu.set(true);
    c.enregistrer();
    expect(service.enregistrerApprovisionnement).toHaveBeenCalledWith(expect.objectContaining({
      fournisseur: 'PHARMA-DISTRIB SARL',
      numeroFacture: 'FA-2026-0412',
      justificatifUrl: LECTURE.justificatif,
      lignes: [
        expect.objectContaining({ idMedicament: 'amox500', quantite: 20, numeroLot: 'AM24K7', prixAchatGnf: 12500 }),
        expect.objectContaining({ idMedicament: 'para500', quantite: 50, prixAchatGnf: 1200 }),
      ],
    }));
  });

  it('sans ligne douteuse, pas de confirmation demandee', () => {
    const { c } = monter({ ...LECTURE, lignes: [LECTURE.lignes[0]!] });
    choisir(c);
    expect(c.peutEnregistrer()).toBe(true);
  });

  it('une lecture sans aucune ligne laisse une ligne vide a remplir', () => {
    const { c } = monter({ ...LECTURE, lignes: [], avertissements: ['AUCUNE_LIGNE'] });
    choisir(c);
    expect(c.lignes()).toHaveLength(1);
    expect(c.lignes()[0]!.idMedicament()).toBe('');
  });

  it("un echec de lecture affiche le message du serveur et ne touche pas au formulaire", () => {
    const { c, service, toastr } = monter();
    c.fournisseur.set('Saisi a la main');
    service.lireFacture.mockReturnValue(throwError(() => ({ status: 400, error: { error: 'Envoyez une photo ou un PDF' } })) as never);
    choisir(c);
    expect(toastr.error).toHaveBeenCalledWith('Envoyez une photo ou un PDF', 'COMMON.ERROR_TITLE');
    expect(c.fournisseur()).toBe('Saisi a la main');
    expect(c.lectureEnCours()).toBe(false);
  });

  it("retirer la facture scannee rend la saisie libre du justificatif", () => {
    const { c } = monter();
    choisir(c);
    c.retirerFactureScannee();
    expect(c.factureScannee()).toBe(false);
  });

  it("l'historique propose de revoir la facture, seulement quand elle a ete scannee", async () => {
    const { el, fixture, service } = monter();
    await fixture.whenStable();
    const boutons = el.querySelectorAll('.bb-appro__voir');
    expect(boutons).toHaveLength(1);
    (boutons[0] as HTMLButtonElement).click();
    expect(service.factureApprovisionnement).toHaveBeenCalledWith('ap-1');
  });
});

describe('un produit absent du catalogue', () => {
  const INCONNU: LectureFactureView = {
    ...LECTURE,
    lignes: [{ libelleLu: 'Gel hydroalcoolique 100 ml', idMedicament: null, quantite: 12, numeroLot: 'GH01', datePeremption: '2028-01-31', prixAchatGnf: 15000, doutes: ['PRODUIT'] }],
  };

  it('se cree depuis la ligne, et il est aussitot choisi', async () => {
    const { c, el, fixture, service } = monter(INCONNU);
    choisir(c);
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[data-action="ouvrir-creation"]')!.click();
    fixture.detectChanges();
    expect(c.creationLibelle()).toBe('Gel hydroalcoolique 100 ml');
    expect(c.creationPrix()).toBe(15000);
    c.creationCategorie.set('HYGIENE');
    c.creerProduit();
    expect(service.creerProduitOfficine).toHaveBeenCalledWith({ libelle: 'Gel hydroalcoolique 100 ml', categorie: 'HYGIENE', prixUnitaireGnf: 15000 });
    expect(c.lignes()[0]!.idMedicament()).toBe('nouveau');
    expect(c.lignes()[0]!.doutes).toEqual([]);
    expect(c.optionsProduits().some((o) => o.valeur === 'nouveau')).toBe(true);
  });

  it('propose aussi la demande d ajout au catalogue, pour un medicament', async () => {
    const { c, el, fixture } = monter(INCONNU);
    choisir(c);
    await fixture.whenStable();
    expect(el.querySelector('a[href="/pharmacien/demandes-produits"]')).not.toBeNull();
  });

  it('rien a creer quand le produit est reconnu', async () => {
    const { c, el, fixture } = monter();
    choisir(c);
    await fixture.whenStable();
    expect(el.querySelector('[data-action="ouvrir-creation"]')).toBeNull();
  });
});
