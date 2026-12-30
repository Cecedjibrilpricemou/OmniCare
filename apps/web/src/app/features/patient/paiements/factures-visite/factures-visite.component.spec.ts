// Les factures des visites du patient, et leur paiement en ligne (lot 3b,
// 2026-12-03) : il voit le reste, paie, puis verifie ; ce qui attend deja une
// confirmation n'est pas propose une seconde fois.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { FactureVisitePatientView } from '@baobaoheath/shared-types';

import { FacturesVisitePatientComponent } from './factures-visite.component';
import { ApiService } from '../../../../core/services/api.service';
import { I18nService } from '../../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const A_PAYER: FactureVisitePatientView = {
  id: 'fv-1', numero: 'FV-2026-000001', structure: 'Clinique Ambroise', creeLe: '2026-12-03T09:00:00.000Z',
  lignes: [{ libelle: 'Consultation', quantite: 1, montantGnf: 100000 }],
  totalGnf: 100000, remiseGnf: 0, payeGnf: 40000, resteGnf: 60000, enAttente: null, partAssureurGnf: 0, assureur: null,
};
const EN_ATTENTE: FactureVisitePatientView = { ...A_PAYER, id: 'fv-2', numero: 'FV-2026-000002', enAttente: { idEncaissement: 'e-7', montantGnf: 60000, urlPaiement: null } };
const SOLDEE: FactureVisitePatientView = { ...A_PAYER, id: 'fv-3', numero: 'FV-2026-000003', payeGnf: 100000, resteGnf: 0 };

function monter(factures: FactureVisitePatientView[], statutVerifie = 'CONFIRME', statutPaye = 'EN_ATTENTE') {
  const api = {
    get: vi.fn(() => of({ success: true, data: factures })),
    post: vi.fn((url: string) => of({
      success: true,
      data: url.endsWith('/payer')
        ? { idEncaissement: 'e-9', urlPaiement: null, statut: statutPaye }
        : { idEncaissement: 'e-9', urlPaiement: null, statut: statutVerifie },
    })),
  };
  const toastr = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [FacturesVisitePatientComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(FacturesVisitePatientComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api, toastr };
}

describe('les factures de visite du patient', () => {
  // Les paiements en mode demo (2026-12-30) : l'API confirme tout de suite.
  it('un paiement confirme d emblee : « paiement effectue », la fenetre se ferme', () => {
    const { c, api, toastr } = monter([A_PAYER], 'CONFIRME', 'CONFIRME');
    c.ouvrir(A_PAYER);
    c.payer();
    expect(toastr.success).toHaveBeenCalledWith('PATIENT.FACTURES_VISITE.PAYE_OK');
    expect(c.aPayer()).toBeNull();
    expect(c.lance()).toBeNull();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('rien a montrer : la section n apparait pas', () => {
    const { el } = monter([]);
    expect(el.querySelector('.bb-fvp')).toBeNull();
  });

  it('montre le reste, et un bouton payer seulement la ou il reste a payer', () => {
    const { el } = monter([A_PAYER, EN_ATTENTE, SOLDEE]);
    const carte = (n: string) => el.querySelector(`[data-facture="${n}"]`)!;
    expect(carte('FV-2026-000001').querySelector('[data-role="reste"]')!.textContent).toContain('60');
    expect(carte('FV-2026-000001').querySelector('[data-action="payer"]')).not.toBeNull();
    // Un paiement attend deja : on verifie, on ne repaie pas.
    expect(carte('FV-2026-000002').querySelector('[data-action="payer"]')).toBeNull();
    expect(carte('FV-2026-000002').querySelector('[data-action="verifier"]')).not.toBeNull();
    expect(carte('FV-2026-000003').querySelector('[data-action="payer"]')).toBeNull();
  });

  it('montre ce que prend l assurance (lot 5)', () => {
    const { el } = monter([{ ...A_PAYER, totalGnf: 300000, partAssureurGnf: 200000, assureur: 'NSIA' }]);
    expect(el.querySelector('[data-role="part-assureur"]')!.textContent).toContain('200');
  });

  it('payer : envoie le mode, et le numero seulement s il est saisi', () => {
    const { c, api } = monter([A_PAYER]);
    c.ouvrir(A_PAYER);
    c.mode.set('MTN_MOMO');
    c.payer();
    expect(api.post).toHaveBeenCalledWith('/patients/factures-visite/fv-1/payer', { modePaiement: 'MTN_MOMO' });
    expect(c.lance()?.idEncaissement).toBe('e-9');

    c.ouvrir(A_PAYER);
    c.numero.set('620 00 00 99');
    c.payer();
    expect(api.post).toHaveBeenLastCalledWith('/patients/factures-visite/fv-1/payer', { modePaiement: 'ORANGE_MONEY', numero: '620000099' });
  });

  it('verifier : confirme, le formulaire se ferme et la liste se recharge', () => {
    const { c, api, toastr } = monter([A_PAYER]);
    c.ouvrir(A_PAYER);
    c.payer();
    c.verifier('e-9');
    expect(api.post).toHaveBeenLastCalledWith('/patients/paiements-visite/e-9/verifier', {});
    expect(toastr.success).toHaveBeenCalledWith('PATIENT.FACTURES_VISITE.PAYE_OK');
    expect(c.aPayer()).toBeNull();
    expect(api.get).toHaveBeenCalledTimes(2);
  });

  it('verifier : toujours en attente, on le dit sans fermer', () => {
    const { c, toastr } = monter([A_PAYER], 'EN_ATTENTE');
    c.ouvrir(A_PAYER);
    c.payer();
    c.verifier('e-9');
    expect(toastr.info).toHaveBeenCalledWith('PATIENT.FACTURES_VISITE.ENCORE_EN_ATTENTE');
    expect(c.aPayer()?.id).toBe('fv-1');
  });

  // Lot T6 : la regle d'annulation de la clinique, montree avant de payer.
  it('une seance en ligne montre la regle d annulation avant le bouton payer ; une autre facture non', () => {
    const SEANCE: FactureVisitePatientView = {
      ...A_PAYER, id: 'fv-4', numero: 'FV-2026-000004',
      seanceEnLigne: { delaiHeures: 2, remboursementTardifPourcent: 0, prevuLe: '2026-12-20T10:00:00Z', limiteAnnulationLe: '2026-12-20T08:00:00Z' },
    };
    const { el } = monter([SEANCE, SOLDEE]);
    const carte = (n: string) => el.querySelector(`[data-facture="${n}"]`)!;
    expect(carte('FV-2026-000004').querySelector('[data-role="regle-annulation"]')!.textContent).toContain('PATIENT.FACTURES_VISITE.REGLE_ANNULATION');
    expect(carte('FV-2026-000004').querySelector('[data-action="payer"]')).not.toBeNull();
    expect(carte('FV-2026-000003').querySelector('[data-role="regle-annulation"]')).toBeNull();
  });
});
