// PH3 : les especes hors des ventes.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { MouvementCaisseView } from '@baobaoheath/shared-types';

import { MouvementsCaisseComponent, naturesPour } from './mouvements-caisse.component';
import { PharmacienService } from '../../../../core/services/pharmacien.service';
import { I18nService } from '../../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const mvt: MouvementCaisseView = {
  id: 'mv-1', idSession: 's-1', sens: 'SORTIE', nature: 'PETITE_DEPENSE', montantGnf: 10_000, motif: 'Achat de sachets',
  statut: 'EN_ATTENTE', motifRefus: null, creeLe: '2026-12-26T10:00:00.000Z', decideLe: null,
  auteur: { id: 'u', prenom: 'Mariama', nom: 'Sow' }, decidePar: null,
};

function monter() {
  const service = {
    mouvementsCaisse: vi.fn(() => of({ success: true, data: [mvt] })),
    ajouterMouvementCaisse: vi.fn(() => of({ success: true, data: mvt })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.configureTestingModule({
    imports: [MouvementsCaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PharmacienService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(MouvementsCaisseComponent);
  fixture.componentRef.setInput('idSession', 's-1');
  fixture.componentRef.setInput('titulaire', false);
  fixture.detectChanges();
  return { fixture, comp: fixture.componentInstance, service, toastr };
}

describe('MouvementsCaisseComponent', () => {
  it('une entree est un apport ou autre ; une sortie ne peut pas etre un apport', () => {
    expect(naturesPour('ENTREE')).toEqual(['APPORT_MONNAIE', 'AUTRE']);
    expect(naturesPour('SORTIE')).not.toContain('APPORT_MONNAIE');
  });

  it('liste les mouvements de la session', async () => {
    const { fixture, service } = monter();
    await fixture.whenStable();
    expect(service.mouvementsCaisse).toHaveBeenCalledWith('s-1');
    expect(fixture.nativeElement.textContent).toContain('Achat de sachets');
  });

  it('exige un montant et un motif, puis previent que la sortie attend un accord', async () => {
    const { comp, service, toastr } = monter();
    comp.changerSens('SORTIE');
    expect(comp.nature()).toBe('VERSEMENT_BANQUE');
    comp.montant.set(10_000);
    comp.motif.set('ok');
    expect(comp.valide()).toBe(false);
    comp.motif.set('Achat de sachets');
    comp.enregistrer();
    expect(service.ajouterMouvementCaisse).toHaveBeenCalledWith('s-1', { sens: 'SORTIE', nature: 'VERSEMENT_BANQUE', montantGnf: 10_000, motif: 'Achat de sachets' });
    expect(toastr.success).toHaveBeenCalledWith('PHARMACIEN.MOUVEMENT.EN_ATTENTE_ACCORD');
  });
});
