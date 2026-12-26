// Le changement d'equipe a la caisse (2026-12-05) : une session ouverte
// pendant une garde terminee est a cloturer. Un rappel, a l'heure de Conakry
// (UTC), qui ne bloque rien.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';

import { CaisseComponent } from './caisse.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';

const SESSION = {
  id: 's1', statut: 'OUVERTE', ouverteLe: '2026-12-05T08:00:00.000Z', clotureeLe: null,
  utilisateur: { id: 'u', prenom: 'Awa', nom: 'Bah' },
  montantOuvertureGnf: 0, montantEspecesEncaisseGnf: 0, montantOrangeMoneyGnf: 0, montantMtnMomoGnf: 0,
  montantTheoriqueGnf: 0, montantCompteGnf: null, ecartGnf: null,
  nombreVentesPayees: 0, nombreVentesEnAttente: 0, nombreVentesAnnulees: 0,
};

function monter(session: Record<string, unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PharmacienService,
        useValue: {
          getStocks: () => of({ success: true, data: [] }),
          getVentes: () => of({ success: true, data: [] }),
          mouvementsCaisse: () => of({ success: true, data: [] }),
          getSessionCaisse: () => of({ success: true, data: session }),
        },
      },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(CaisseComponent);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('caisse : le changement d equipe', () => {
  it('rappelle de cloturer, avec l heure du changement', () => {
    const el = monter({ ...SESSION, aCloturer: true, finGarde: '2026-12-05T19:00:00.000Z' });
    const rappel = el.querySelector('[data-role="a-cloturer"]');
    expect(rappel).not.toBeNull();
    expect(rappel!.textContent).toContain('19:00');
  });

  it('rien tant que la garde n est pas finie', () => {
    const el = monter({ ...SESSION, aCloturer: false, finGarde: '2026-12-05T19:00:00.000Z' });
    expect(el.querySelector('[data-role="a-cloturer"]')).toBeNull();
  });
});
