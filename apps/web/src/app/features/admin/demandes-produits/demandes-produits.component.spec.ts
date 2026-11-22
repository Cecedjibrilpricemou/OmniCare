// Les demandes d'ajout au catalogue, cote super admin.
//
// Ce que ce fichier tient :
//   - la page s'ouvre sur les demandes en attente ;
//   - rattacher a un produit suggere n'envoie que son identifiant ;
//   - ajouter au catalogue envoie la fiche corrigee, sans champ vide ;
//   - refuser exige un vrai motif ;
//   - une decision prise relit la file.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { DemandeProduitView } from '@baobaoheath/shared-types';

import { DemandesProduitsAdminComponent } from './demandes-produits.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const demande = (o: Partial<DemandeProduitView> = {}): DemandeProduitView => ({
  id: 'dp-1', numero: 'DP-2026-000001', libelle: 'Artesunate 60 mg injectable', dci: 'Artesunate', forme: 'Poudre injectable',
  dosage: '60 mg', nomCommercial: null, numeroAmm: 'GN-1234', laboratoire: null, commentaire: null,
  statut: 'EN_ATTENTE', motifRefus: null, creeLe: '2026-11-22T10:00:00.000Z', traiteLe: null, medicament: null,
  structure: { id: 'st-1', nom: 'Pharmacie du Port' }, demandeur: { prenom: 'Aïssata', nom: 'Camara' },
  suggestions: [{ id: 'med-3', libelle: 'Artesun 60', dci: 'Artesunate', forme: 'Injectable', dosage: '60 mg', numeroAmm: 'GN-1234', ressemblance: 1, memeAmm: true }],
  ...o,
});

function monter(demandes: DemandeProduitView[]) {
  const service = {
    demandesProduit: vi.fn(() => of({ success: true, data: demandes })),
    accepterDemandeProduit: vi.fn(() => of({ success: true, data: demande({ statut: 'ACCEPTEE' }) })),
    refuserDemandeProduit: vi.fn(() => of({ success: true, data: demande({ statut: 'REFUSEE' }) })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [DemandesProduitsAdminComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(DemandesProduitsAdminComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

async function ouvrirLaPremiere(fixture: ReturnType<typeof monter>['fixture'], el: HTMLElement) {
  (el.querySelector('.dpa-item') as HTMLButtonElement).click();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe("les demandes d'ajout au catalogue (super admin)", () => {
  it("s'ouvre sur les demandes en attente", () => {
    const { el, service } = monter([demande()]);
    expect(service.demandesProduit).toHaveBeenCalledWith('EN_ATTENTE');
    expect(el.querySelector('.dpa-item__extrait')!.textContent).toContain('Pharmacie du Port');
  });

  it("montre le produit deja la, meme AMM signalee, et y rattache la demande", async () => {
    const { el, fixture, service } = monter([demande()]);
    await ouvrirLaPremiere(fixture, el);
    expect(el.querySelector('.dpa-suggestion--amm')).not.toBeNull();
    (el.querySelector('.dpa-rattacher') as HTMLButtonElement).click();
    expect(service.accepterDemandeProduit).toHaveBeenCalledWith('dp-1', { idMedicamentExistant: 'med-3' });
    expect(service.demandesProduit).toHaveBeenCalledTimes(2);
  });

  it('ajoute la fiche corrigee au catalogue, sans envoyer les champs vides', async () => {
    const { el, fixture, c, service } = monter([demande()]);
    await ouvrirLaPremiere(fixture, el);
    c.fiche!.libelle = '  Artesunate 60 mg poudre pour injection ';
    c.fiche!.prixUnitaireGnf = 45000.4;
    c.ajouterAuCatalogue();
    expect(service.accepterDemandeProduit).toHaveBeenCalledWith('dp-1', {
      libelle: 'Artesunate 60 mg poudre pour injection', dci: 'Artesunate', forme: 'Poudre injectable', dosage: '60 mg',
      numeroAmm: 'GN-1234', prixUnitaireGnf: 45000, listeEssentielle: false, estReglemente: false,
    });
  });

  it('refuser exige un vrai motif', async () => {
    const { el, fixture, c, service } = monter([demande()]);
    await ouvrirLaPremiere(fixture, el);
    c.motif = 'non';
    fixture.detectChanges();
    expect((el.querySelector('.dpa-refuser') as HTMLButtonElement).disabled).toBe(true);
    c.refuser();
    expect(service.refuserDemandeProduit).not.toHaveBeenCalled();
    c.motif = '  Pas d AMM en Guinee ';
    c.refuser();
    expect(service.refuserDemandeProduit).toHaveBeenCalledWith('dp-1', 'Pas d AMM en Guinee');
  });

  it("une demande traitee n'offre plus de decision", async () => {
    const { el, fixture } = monter([demande({ statut: 'REFUSEE', motifRefus: 'Pas d AMM en Guinee', suggestions: undefined })]);
    await ouvrirLaPremiere(fixture, el);
    expect(el.querySelector('.dpa-decision--refus')!.textContent).toContain('PHARMACIEN.DEMANDES_PRODUIT.MOTIF');
    expect(el.querySelector('.dpa-refuser')).toBeNull();
    expect(el.querySelector('.dpa-ajouter')).toBeNull();
  });
});
