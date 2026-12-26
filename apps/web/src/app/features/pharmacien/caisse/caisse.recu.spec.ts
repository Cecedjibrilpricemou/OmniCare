// Le reçu d'une vente (2026-11-24) : un bouton sur chaque vente de
// l'historique, et, juste apres une vente reglee, un bandeau qui propose de
// l'imprimer. Le reçu s'ouvre sur un geste du vendeur : ouvert tout seul, le
// navigateur le bloquerait comme une fenetre surgissante.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';

import { CaisseComponent } from './caisse.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';

const VENTE = {
  id: 'v1', numero: 'VE-2026-000123', statut: 'PAYEE', montantBrutGnf: 1000, remiseGnf: 0, montantNetGnf: 1000,
  montantAssureGnf: 0, montantPatientGnf: 1000, modePaiement: 'ESPECES', creeLe: new Date().toISOString(),
  vendeur: { id: 'u', prenom: 'Awa', nom: 'Bah' }, lignes: [],
};

function monter() {
  TestBed.resetTestingModule();
  const ouvrirRecuVente = vi.fn();
  TestBed.configureTestingModule({
    imports: [CaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PharmacienService,
        useValue: {
          getStocks: () => of({ success: true, data: [] }),
          getVentes: () => of({ success: true, data: [VENTE] }),
          mouvementsCaisse: () => of({ success: true, data: [] }),
          getSessionCaisse: () => of({ success: true, data: null }),
          ouvrirRecuVente,
        },
      },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(CaisseComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { c: fixture.componentInstance, el, rendre: () => { fixture.detectChanges(); return el; }, ouvrirRecuVente };
}

describe('caisse : le reçu', () => {
  it("chaque vente de l'historique a son bouton « Reçu »", () => {
    const { el, ouvrirRecuVente } = monter();
    const bouton = el.querySelector<HTMLButtonElement>('.bb-caisse__recu')!;
    expect(bouton).not.toBeNull();
    bouton.click();
    expect(ouvrirRecuVente).toHaveBeenCalledWith('v1');
  });

  it('apres une vente reglee, un bandeau propose le reçu, puis s efface une fois imprime', () => {
    const { c, rendre, ouvrirRecuVente } = monter();
    c.recuAImprimer.set(VENTE as never);
    const bandeau = rendre().querySelector('.bb-caisse__recu-pret')!;
    expect(bandeau.textContent).toContain('VE-2026-000123');
    bandeau.querySelector<HTMLButtonElement>('.bb-caisse__recu--fort')!.click();
    expect(ouvrirRecuVente).toHaveBeenCalledWith('v1');
    expect(rendre().querySelector('.bb-caisse__recu-pret')).toBeNull();
  });

  it('chaque cle existe en francais et en anglais', () => {
    for (const lg of ['fr', 'en']) {
      const d = JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
      for (const cle of ['RECU', 'RECU_PRET', 'RECU_IMPRIMER']) {
        expect(typeof d.PHARMACIEN.CAISSE[cle], `${lg} ${cle}`).toBe('string');
      }
    }
  });
});
