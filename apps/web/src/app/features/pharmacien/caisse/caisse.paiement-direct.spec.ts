// A la caisse, deux voies pour un paiement Orange ou MTN (2026-11-30) :
//   - sur le telephone du client : la demande lui arrive, il confirme avec
//     son code secret ; l'attente le dit, sans QR a scanner ;
//   - par le QR marchand de la pharmacie : paye hors de la plateforme, la
//     reference du SMS est exigee et la vente est reglee aussitot.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { DELAI_VENTE_EN_ATTENTE_MINUTES } from '@baobaoheath/shared-types';
import type { CreerVenteDto, VenteComptoirView } from '@baobaoheath/shared-types';

import { CaisseComponent } from './caisse.component';
import { PharmacienService } from '../../../core/services/pharmacien.service';

const STOCK = {
  id: 's-doli', quantite: 6, seuilAlerte: 2, unite: 'boite', margeGnf: 0, codeBarres: '3400930000017',
  medicament: { id: 'doli', libelle: 'Doliprane 500 mg', dci: null, nomCommercial: null, forme: null, dosage: null, categorie: 'MEDICAMENT', prixUnitaireGnf: 20000 },
};

function monter(venteRendue: Partial<VenteComptoirView> = {}) {
  const envoyes: CreerVenteDto[] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [CaisseComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: PharmacienService,
        useValue: {
          getStocks: () => of({ success: true, data: [STOCK] }),
          getVentes: () => of({ success: true, data: [] }),
          mouvementsCaisse: () => of({ success: true, data: [] }),
          getSessionCaisse: () => of({ success: true, data: { id: 'sess-1', statut: 'OUVERTE', ouverteLe: '2026-11-30T08:00:00Z', montantOuvertureGnf: 0, utilisateur: { prenom: 'Awa', nom: 'Bah' } } }),
          enregistrerVente: (dto: CreerVenteDto) => {
            envoyes.push(dto);
            return of({ success: true, data: { id: 'v-1', numero: 'VE-1', statut: 'PAYEE', ...venteRendue } });
          },
        },
      },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(CaisseComponent);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  const rendre = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  return { c, envoyes, rendre };
}

function panierOrange(c: CaisseComponent) {
  c.codeScan.set('3400930000017');
  c.scannerProduit();
  c.modePaiement.set('ORANGE_MONEY');
}

describe('caisse : le paiement Orange ou MTN', () => {
  it('sur le telephone du client : le numero part, sans QR marchand', () => {
    const { c, envoyes } = monter({ statut: 'EN_ATTENTE', urlPaiement: null, numeroOperateur: '620000001' });
    panierOrange(c);
    expect(c.peutEncaisser()).toBe(false);
    c.numeroOperateur.set('620000001');
    c.encaisser();
    expect(envoyes[0]).toMatchObject({ modePaiement: 'ORANGE_MONEY', numeroOperateur: '620000001' });
    expect(envoyes[0].qrMarchand).toBeUndefined();
    // Une demande partie sur le telephone ouvre l'attente, sans lien a scanner.
    expect(c.attente()?.id).toBe('v-1');
  });

  it('par le QR marchand : la reference du SMS est exigee, le numero n est pas demande', () => {
    const { c, envoyes, rendre } = monter();
    panierOrange(c);
    c.qrMarchand.set(true);
    const el = rendre();
    expect(el.querySelector('#c-reference')).not.toBeNull();
    expect(el.querySelector('#c-numero')).toBeNull();

    c.referenceQr.set('MP1');
    expect(c.peutEncaisser()).toBe(false);
    c.referenceQr.set(' MP241130.1522 ');
    c.encaisser();
    expect(envoyes[0]).toEqual(expect.objectContaining({
      modePaiement: 'ORANGE_MONEY', qrMarchand: true, referenceTransaction: 'MP241130.1522',
    }));
    expect(envoyes[0].numeroOperateur).toBeUndefined();
  });

  it('l attente d une demande directe le dit, sans QR ni lien', () => {
    const { c, rendre } = monter();
    c.attente.set({ id: 'v-1', numero: 'VE-1', statut: 'EN_ATTENTE', urlPaiement: null, numeroOperateur: '620000001', statutOperateur: 'pending' } as VenteComptoirView);
    let el = rendre();
    expect(el.querySelector('.bb-caisse__attente-direct')!.textContent).toContain('620000001');
    expect(el.querySelector('.bb-caisse__attente img')).toBeNull();
    expect(el.querySelector('.bb-caisse__attente-lien')).toBeNull();
    expect(el.querySelector('.bb-caisse__attente-echec')).toBeNull();

    c.attente.set({ ...c.attente()!, statutOperateur: 'error' });
    el = rendre();
    expect(el.querySelector('.bb-caisse__attente-echec')).not.toBeNull();
  });

  it('l attente d un lien de paiement garde son lien', () => {
    const { c, rendre } = monter();
    c.attente.set({ id: 'v-1', numero: 'VE-1', statut: 'EN_ATTENTE', urlPaiement: 'https://chapchappay.com/pay/x', statutOperateur: 'new' } as VenteComptoirView);
    const el = rendre();
    expect(el.querySelector('.bb-caisse__attente-lien')!.textContent).toContain('https://chapchappay.com/pay/x');
    expect(el.querySelector('.bb-caisse__attente-direct')).toBeNull();
  });

  // A1 (2026-12-13) : la plateforme annule une vente mobile non payee en
  // 30 minutes ; le pharmacien le sait avant que ca arrive.
  it.each([
    ['sur le telephone du client', { urlPaiement: null, numeroOperateur: '620000001', statutOperateur: 'pending' }],
    ['par un lien de paiement', { urlPaiement: 'https://chapchappay.com/pay/x', statutOperateur: 'new' }],
  ])('l attente dit le delai avant annulation (%s)', (_voie, vente) => {
    const { c, rendre } = monter();
    c.attente.set({ id: 'v-1', numero: 'VE-1', statut: 'EN_ATTENTE', ...vente } as VenteComptoirView);
    const delai = rendre().querySelector('[data-role="delai-attente"]');
    expect(delai).not.toBeNull();
    expect(delai!.textContent).toContain(`${DELAI_VENTE_EN_ATTENTE_MINUTES} minutes`);
    expect(delai!.textContent).not.toContain('{{');
  });
});
