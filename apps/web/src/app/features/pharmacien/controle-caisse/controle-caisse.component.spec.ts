// PH3 : le controle du soir.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ControleSoirView } from '@baobaoheath/shared-types';

import { ControleCaisseComponent } from './controle-caisse.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const CONTROLE: ControleSoirView = {
  date: '2026-12-26',
  caissesOuvertes: [],
  caissesAvecEcart: [],
  ventesAnnulees: [{ id: 'v', numero: 'VE-9', montantNetGnf: 5_000, motifAnnulation: 'Erreur de produit', annuleeLe: null, annuleePar: null }],
  sortiesEnAttente: [{
    id: 'mv-1', idSession: 's-1', sens: 'SORTIE', nature: 'PETITE_DEPENSE', montantGnf: 10_000, motif: 'Achat de sachets',
    statut: 'EN_ATTENTE', motifRefus: null, creeLe: '2026-12-26T10:00:00.000Z', decideLe: null,
    auteur: { id: 'u', prenom: 'Mariama', nom: 'Sow' }, decidePar: null,
  }],
  ventesEnAttente: 1,
  remboursements: { nombre: 0, montantGnf: 0 },
};

function monter() {
  const service = {
    controleCaisse: vi.fn(() => of({ success: true, data: CONTROLE })),
    deciderMouvementCaisse: vi.fn(() => of({ success: true, data: {} })),
  };
  TestBed.configureTestingModule({
    imports: [ControleCaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: PharmacienService, useValue: service },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ControleCaisseComponent);
  fixture.detectChanges();
  return { fixture, comp: fixture.componentInstance, service };
}

describe('ControleCaisseComponent', () => {
  it('montre les sorties a decider et les ventes annulees avec leur motif', async () => {
    const { fixture } = monter();
    await fixture.whenStable();
    const texte = fixture.nativeElement.textContent as string;
    expect(texte).toContain('Achat de sachets');
    expect(texte).toContain('Erreur de produit');
  });

  it('accepte sans motif, refuse avec un motif', () => {
    const { comp, service } = monter();
    const m = CONTROLE.sortiesEnAttente[0]!;
    comp.decider(m, true);
    expect(service.deciderMouvementCaisse).toHaveBeenCalledWith('mv-1', { accepter: true });
    comp.motifs.set({ 'mv-1': 'Pas de justificatif' });
    comp.decider(m, false);
    expect(service.deciderMouvementCaisse).toHaveBeenLastCalledWith('mv-1', { accepter: false, motifRefus: 'Pas de justificatif' });
  });

  it('change de jour', () => {
    const { comp, service } = monter();
    comp.changerJour('2026-12-25');
    expect(service.controleCaisse).toHaveBeenLastCalledWith('2026-12-25');
  });
});
