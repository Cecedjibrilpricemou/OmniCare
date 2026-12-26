// R1 / R2 : le numero de reversement et les releves, cote structure.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { MesRelevesView, ReleveMensuelView } from '@baobaoheath/shared-types';

import { ArgentStructureComponent } from './argent-structure.component';
import { ArgentService } from '../../../core/services/argent.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const COURANT: ReleveMensuelView = {
  mois: '2026-12', arrete: false, arreteLe: null, nomStructure: 'Pharmacie du Port',
  encaisseGnf: 100_000, rembourseGnf: 0, commissionGnf: 2_500, regularisationGnf: 0, aReverserGnf: 97_500,
  regularisations: [], jours: [{ jour: '2026-12-20', encaisseGnf: 100_000, rembourseGnf: 0, commissionGnf: 2_500, paiements: 1 }],
};
const RELEVES: MesRelevesView = { courant: COURANT, arretes: [] };

function monter(echec = false) {
  const service = {
    compte: vi.fn(() => of({ success: true, data: { operateur: null, numero: null, enAttente: null } })),
    releves: vi.fn(() => of({ success: true, data: RELEVES })),
    releve: vi.fn(() => of({ success: true, data: COURANT })),
    changerCompte: vi.fn(() => echec
      ? throwError(() => ({ error: { message: 'Mot de passe incorrect' } }))
      : of({ success: true, data: { operateur: 'ORANGE_MONEY', numero: null, enAttente: { operateur: 'ORANGE_MONEY', numero: '62••••45', applicableLe: '2026-12-28T10:00:00.000Z' } } })),
  };
  const toastr = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.configureTestingModule({
    imports: [ArgentStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ArgentService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ArgentStructureComponent);
  fixture.detectChanges();
  return { fixture, comp: fixture.componentInstance, service, toastr, el: fixture.nativeElement as HTMLElement };
}

describe('ArgentStructureComponent', () => {
  it('charge le compte et le releve du mois en cours', () => {
    const { service, el } = monter();
    expect(service.compte).toHaveBeenCalled();
    expect(service.releves).toHaveBeenCalled();
    expect(el.textContent).toContain('ARGENT.AUCUN_NUMERO');
  });

  it('n\'envoie rien sans numero ni mot de passe', () => {
    const { comp, service } = monter();
    comp.numero.set('620000045');
    comp.changer();
    expect(service.changerCompte).not.toHaveBeenCalled();
  });

  it('change le numero puis efface le mot de passe', () => {
    const { comp, service, toastr } = monter();
    comp.numero.set(' 620000045 ');
    comp.motDePasse.set('secret-test');
    comp.changer();
    expect(service.changerCompte).toHaveBeenCalledWith({ operateur: 'ORANGE_MONEY', numero: '620000045', motDePasse: 'secret-test' });
    expect(comp.motDePasse()).toBe('');
    expect(comp.compte()?.enAttente?.numero).toBe('62••••45');
    expect(toastr.success).toHaveBeenCalledWith('ARGENT.NUMERO_ENREGISTRE');
  });

  it('efface aussi le mot de passe en cas d\'erreur', () => {
    const { comp, toastr } = monter(true);
    comp.numero.set('620000045');
    comp.motDePasse.set('faux');
    comp.changer();
    expect(comp.motDePasse()).toBe('');
    expect(toastr.error).toHaveBeenCalledWith('Mot de passe incorrect');
  });

  it('ouvre le detail d\'un mois', () => {
    const { comp, service } = monter();
    comp.voir('2026-12');
    expect(service.releve).toHaveBeenCalledWith('2026-12');
    expect(comp.choisi()?.aReverserGnf).toBe(97_500);
  });
});
