// PH3 : le rapport Z.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { RapportZView } from '@baobaoheath/shared-types';

import { RapportZComponent } from './rapport-z.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const Z: RapportZView = {
  nomStructure: 'Pharmacie du Port',
  session: {
    id: 's-1', statut: 'CLOTUREE', montantOuvertureGnf: 50_000, montantEspecesEncaisseGnf: 30_000, montantOrangeMoneyGnf: 0, montantMtnMomoGnf: 0,
    montantTheoriqueGnf: 80_000, montantCompteGnf: 79_000, ecartGnf: -1_000, motifEcart: 'Monnaie rendue en trop',
    nombreVentesPayees: 3, nombreVentesEnAttente: 0, nombreVentesAnnulees: 1, ouverteLe: '2026-12-26T08:00:00.000Z', clotureeLe: '2026-12-26T19:00:00.000Z',
    utilisateur: { id: 'u', prenom: 'Mariama', nom: 'Sow' },
  },
  chiffreAffairesGnf: 30_000, partAssureurGnf: 0, encaissementsParMode: [{ modePaiement: 'ESPECES', montantGnf: 30_000, nombre: 3 }],
  montantRembourseGnf: 0, mouvements: [], ventesAnnulees: [], edite: '2026-12-26T19:05:00.000Z',
};

describe('RapportZComponent', () => {
  it('charge le rapport de la session de la route et montre attendu, compte, ecart', async () => {
    const service = { rapportZ: vi.fn(() => of({ success: true, data: Z })) };
    TestBed.configureTestingModule({
      imports: [RapportZComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 's-1' }) } } },
        { provide: PharmacienService, useValue: service },
        { provide: I18nService, useClass: I18nMaquette },
      ],
    });
    const fixture = TestBed.createComponent(RapportZComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(service.rapportZ).toHaveBeenCalledWith('s-1');
    const texte = fixture.nativeElement.textContent as string;
    expect(texte).toContain('Pharmacie du Port');
    expect(texte).toContain('Monnaie rendue en trop');
    expect(texte).toContain('PHARMACIEN.Z.ATTENDU');
  });
});
