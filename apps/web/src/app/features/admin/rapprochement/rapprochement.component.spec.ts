// Le rapprochement des paiements dans le back-office (EF-08-08, 2026-11-29).
//
// Ce que ce fichier tient :
//   - les ecarts a traiter viennent en tete, avec leurs montants ;
//   - un ecart se traite avec une note, jamais sans ;
//   - un jour se relance, et la page se recharge ;
//   - sans passerelle, l'ecran le dit ;
//   - chaque texte existe en francais et en anglais.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { EcartPaiementView, RapprochementsView } from '@baobaoheath/shared-types';

import { RapprochementComponent } from './rapprochement.component';
import { AdminService } from '../../../core/services/admin.service';

const ECART: EcartPaiementView = {
  id: 'e-1', jour: '2026-11-28', type: 'PAYE_SANS_OPERATEUR', idOperation: 'op-1',
  montantAttenduGnf: 25000, montantOperateurGnf: 25000, statutPlateforme: 'PAYEE', statutOperateur: 'failed',
  detail: 'Enregistre comme paye, mais l operateur ne confirme pas.', corrigeAuto: false,
  origine: 'FACTURE', structure: 'Pharmacie Kipé', traiteLe: null, noteTraitement: null, traitePar: null,
};

function donnees(sur: Partial<RapprochementsView> = {}): RapprochementsView {
  return {
    configure: true,
    jours: [{ jour: '2026-11-28', commenceLe: '2026-11-29T01:00:00Z', termineLe: '2026-11-29T01:01:00Z', lues: 42, ecarts: 1, corriges: 2 }],
    aTraiter: [ECART],
    traites: [{ ...ECART, id: 'e-2', type: 'ENCAISSE_NON_ENREGISTRE', corrigeAuto: true }],
    ...sur,
  };
}

function monter(d: RapprochementsView = donnees()) {
  const appels = { chargements: 0, traites: [] as unknown[], relances: [] as string[] };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RapprochementComponent],
    providers: [
      provideZonelessChangeDetection(),
      {
        provide: AdminService,
        useValue: {
          rapprochements: () => { appels.chargements++; return of({ success: true, data: d }); },
          traiterEcartPaiement: (id: string, note: string) => { appels.traites.push({ id, note }); return of({ success: true }); },
          relancerRapprochement: (jour: string) => { appels.relances.push(jour); return of({ success: true, data: null }); },
        },
      },
      { provide: ToastrService, useValue: { success() {}, error() {} } },
    ],
  });
  const fixture = TestBed.createComponent(RapprochementComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { c: fixture.componentInstance, el, appels, rendre: () => { fixture.detectChanges(); return el; } };
}

describe('rapprochement des paiements', () => {
  it('les ecarts a traiter en tete, avec ce qui differe', () => {
    const { el } = monter();
    const ecart = el.querySelector('.bb-rappro__ecart')!;
    expect(ecart.getAttribute('data-type')).toBe('PAYE_SANS_OPERATEUR');
    expect(ecart.textContent).toContain('Pharmacie Kipé');
    expect(ecart.textContent).toContain('op-1');
    expect(el.querySelectorAll('.bb-rappro__table tbody tr')).toHaveLength(1);
  });

  it('un ecart se traite avec une note, jamais sans', () => {
    const { c, appels } = monter();
    c.ouvrirTraitement(ECART);
    c.note.set('ok');
    c.traiter(ECART);
    expect(appels.traites).toEqual([]);
    c.note.set('Rembourse au comptoir le 30/11');
    c.traiter(ECART);
    expect(appels.traites).toEqual([{ id: 'e-1', note: 'Rembourse au comptoir le 30/11' }]);
    expect(appels.chargements).toBe(2);
  });

  it('relancer un jour recharge la page', () => {
    const { c, appels } = monter();
    c.relancer('2026-11-28');
    expect(appels.relances).toEqual(['2026-11-28']);
    expect(appels.chargements).toBe(2);
  });

  it('sans passerelle : l ecran le dit, et rien ne se relance', () => {
    const { el } = monter(donnees({ configure: false, aTraiter: [], traites: [] }));
    expect(el.querySelector('.bb-rappro__avis')).not.toBeNull();
    const relancer = el.querySelector<HTMLButtonElement>('.bb-rappro__table tbody button')!;
    expect(relancer.disabled).toBe(true);
  });

  it('chaque cle existe en francais et en anglais', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    expect(Object.keys(en.ADMIN.RAPPROCHEMENT).sort()).toEqual(Object.keys(fr.ADMIN.RAPPROCHEMENT).sort());
    for (const t of ['PAYE_SANS_OPERATEUR', 'ENCAISSE_NON_ENREGISTRE', 'ENCAISSE_ANNULE', 'MONTANT_DIFFERENT', 'ILLISIBLE']) {
      expect(typeof fr.ADMIN.RAPPROCHEMENT[`TYPE_${t}`], t).toBe('string');
    }
    expect(typeof en.ADMIN.NAV_RAPPROCHEMENT).toBe('string');
  });
});
