// Demander l'ajout d'un medicament au catalogue national, cote pharmacie.
//
// Ce que ce fichier tient :
//   - sans nom, molecule, forme et dosage, rien ne part ;
//   - les champs facultatifs laisses vides ne partent pas ;
//   - la demande envoyee s'ajoute en tete de liste, le formulaire se vide ;
//   - la reponse du super admin se lit : produit au catalogue, ou motif du refus.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { DemandeProduitView } from '@baobaoheath/shared-types';

import { DemandesProduitsComponent } from './demandes-produits.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const demande = (o: Partial<DemandeProduitView> = {}): DemandeProduitView => ({
  id: 'dp-1', numero: 'DP-2026-000001', libelle: 'Artesunate 60 mg injectable', dci: 'Artesunate', forme: 'Poudre injectable',
  dosage: '60 mg', nomCommercial: null, numeroAmm: null, laboratoire: null, commentaire: null,
  statut: 'EN_ATTENTE', motifRefus: null, creeLe: '2026-11-22T10:00:00.000Z', traiteLe: null, medicament: null, ...o,
});

function monter(demandes: DemandeProduitView[]) {
  const service = {
    mesDemandesProduit: vi.fn(() => of({ success: true, data: demandes })),
    demanderAjoutProduit: vi.fn(() => of({ success: true, data: demande({ id: 'dp-2', numero: 'DP-2026-000002' }) })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [DemandesProduitsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: PharmacienService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(DemandesProduitsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

describe("demander l'ajout d'un medicament", () => {
  it('sans nom, molecule, forme et dosage, rien ne part', () => {
    const { c, service } = monter([]);
    c.form.libelle = 'Artesunate 60 mg';
    c.form.dci = 'Artesunate';
    c.form.forme = '   ';
    c.form.dosage = '60 mg';
    expect(c.peutEnvoyer()).toBe(false);
    c.envoyer();
    expect(service.demanderAjoutProduit).not.toHaveBeenCalled();
  });

  it("envoie la demande sans les champs vides, l'ajoute en tete et vide le formulaire", () => {
    const { c, service, toastr } = monter([demande()]);
    Object.assign(c.form, { libelle: 'Artemether', dci: 'Artemether', forme: 'Injectable', dosage: '80 mg', numeroAmm: 'GN-77', laboratoire: '  ' });
    c.envoyer();
    expect(service.demanderAjoutProduit).toHaveBeenCalledWith({ libelle: 'Artemether', dci: 'Artemether', forme: 'Injectable', dosage: '80 mg', numeroAmm: 'GN-77' });
    expect(c.demandes().map((d) => d.id)).toEqual(['dp-2', 'dp-1']);
    expect(c.form.libelle).toBe('');
    expect(toastr.success).toHaveBeenCalled();
  });

  it('montre la reponse : produit au catalogue, ou motif du refus', () => {
    const { el } = monter([
      demande({ statut: 'ACCEPTEE', medicament: { id: 'med-9', libelle: 'Artesunate 60 mg' } }),
      demande({ id: 'dp-3', statut: 'REFUSEE', motifRefus: 'Pas d AMM en Guinee' }),
    ]);
    const statuts = Array.from(el.querySelectorAll('.dp-statut')).map((s) => s.getAttribute('data-statut'));
    expect(statuts).toEqual(['ACCEPTEE', 'REFUSEE']);
    expect(el.querySelector('.dp-demande__reponse')!.textContent).toContain('PHARMACIEN.DEMANDES_PRODUIT.AU_CATALOGUE');
    expect(el.querySelector('.dp-demande__reponse--refus')).not.toBeNull();
  });
});
