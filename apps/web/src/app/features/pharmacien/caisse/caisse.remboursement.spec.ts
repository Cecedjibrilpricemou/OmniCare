// Rembourser une vente au comptoir (EF-08-07, 2026-12-01) : total ou
// partiel, motive, jamais plus que le paye ; un agent demande l'accord du
// titulaire quand le serveur l'exige.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { RembourserVenteDto, VenteComptoirView } from '@baobaoheath/shared-types';

import { CaisseComponent } from './caisse.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';

const VENTE = {
  id: 'v-1', numero: 'VE-1', statut: 'PAYEE', montantBrutGnf: 20000, remiseGnf: 0, montantNetGnf: 20000,
  montantAssureGnf: 0, montantPatientGnf: 20000, montantRembourseGnf: 5000, remboursements: [],
  modePaiement: 'ESPECES', lignes: [], vendeur: { id: 'u', prenom: 'A', nom: 'B' }, creeLe: '2026-12-01T08:00:00Z',
} as unknown as VenteComptoirView;

function monter(reponses: Array<'ok' | 403> = ['ok']) {
  const envoyes: RembourserVenteDto[] = [];
  TestBed.resetTestingModule();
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
          getSessionCaisse: () => of({ success: true, data: { id: 's-1', statut: 'OUVERTE', ouverteLe: '2026-12-01T08:00:00Z', montantOuvertureGnf: 0, utilisateur: { prenom: 'A', nom: 'B' } } }),
          rembourserVente: (_id: string, dto: RembourserVenteDto) => {
            envoyes.push(dto);
            const r = reponses.shift() ?? 'ok';
            return r === 403 ? throwError(() => ({ status: 403 })) : of({ success: true, data: { ...VENTE, montantRembourseGnf: 20000 } });
          },
        },
      },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(CaisseComponent);
  fixture.detectChanges();
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c: fixture.componentInstance, envoyes, rendre };
}

describe('caisse : rembourser', () => {
  it('le bouton et le deja-rembourse apparaissent sur une vente payee', () => {
    const el = monter().rendre();
    expect(el.querySelector('[data-action="rembourser"]')).not.toBeNull();
    expect(el.querySelector('[data-role="rembourse"]')!.textContent).toContain('5');
  });

  it('propose le reste, refuse au-dela, exige un motif, puis envoie', () => {
    const { c, envoyes } = monter();
    c.demanderRemboursement(VENTE);
    expect(c.montantRemboursement()).toBe(15000);
    c.motifRemboursement.set('Produit abime');
    c.montantRemboursement.set(15001);
    expect(c.peutRembourser()).toBe(false);
    c.montantRemboursement.set(15000);
    c.motifRemboursement.set('non');
    expect(c.peutRembourser()).toBe(false);
    c.motifRemboursement.set('Produit abime');
    c.confirmerRemboursement();
    expect(envoyes).toEqual([{ montantGnf: 15000, modePaiement: 'ESPECES', motif: 'Produit abime' }]);
    expect(c.remboursementVente()).toBeNull();
  });

  it('un agent : le serveur exige le titulaire, l accord part au second envoi', () => {
    const { c, envoyes } = monter([403, 'ok']);
    c.demanderRemboursement(VENTE);
    c.motifRemboursement.set('Produit abime');
    c.confirmerRemboursement();
    expect(c.validationTitulaireRequise()).toBe(true);
    expect(c.peutRembourser()).toBe(false);
    c.telephoneTitulaire.set('620000001');
    c.motDePasseTitulaire.set('secret');
    c.confirmerRemboursement();
    expect(envoyes[1].autorisationTitulaire).toEqual({ telephone: '620000001', motDePasse: 'secret' });
  });
});
