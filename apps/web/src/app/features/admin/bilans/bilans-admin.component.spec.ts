// Les bilans des structures, cote super admin (2026-12-31).
//
// Ce que ce fichier tient :
//   - la page s'ouvre sur le mois dernier, celui des reversements ;
//   - un mois, un trimestre ou une annee donnent la bonne periode ;
//   - un clic sur un type ne montre que ses structures, et leur total ;
//   - un clic sur une structure ouvre son detail : par origine, par mois ou par jour ;
//   - un bilan provisoire le dit ;
//   - chaque texte existe en francais et en anglais.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { BilanStructureView, BilanStructuresView, ChiffresBilanView } from '@baobaoheath/shared-types';

import { BilansAdminComponent, choixParDefaut, periodeChoisie } from './bilans-admin.component';
import { ArgentService } from '../../../core/services/argent.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';
import fr from '../../../shared/i18n/fr.json';
import en from '../../../shared/i18n/en.json';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const C = (aReverserGnf: number, o: Partial<ChiffresBilanView> = {}): ChiffresBilanView => ({
  paiements: 2, encaisseGnf: aReverserGnf, rembourseGnf: 0, commissionGnf: 0, regularisationGnf: 0, aReverserGnf, ...o,
});

const BILAN: BilanStructuresView = {
  periode: '2026-11', type: 'MOIS', mois: ['2026-11'], provisoire: false,
  total: C(300_000, { paiements: 6 }),
  parType: [
    { typeStructure: 'PHARMACIE', structures: 2, ...C(250_000, { paiements: 4 }) },
    { typeStructure: 'CLINIQUE', structures: 1, ...C(50_000) },
  ],
  structures: [
    { idStructure: 'ph-1', nomStructure: 'Pharmacie du Port', typeStructure: 'PHARMACIE', compteRenseigne: true, provisoire: false, ...C(200_000) },
    { idStructure: 'ph-2', nomStructure: 'Pharmacie Centrale', typeStructure: 'PHARMACIE', compteRenseigne: false, provisoire: false, ...C(50_000) },
    { idStructure: 'cl-1', nomStructure: 'Clinique Test', typeStructure: 'CLINIQUE', compteRenseigne: true, provisoire: false, ...C(50_000) },
  ],
};

const DETAIL = (type: 'MOIS' | 'TRIMESTRE'): BilanStructureView => ({
  periode: type === 'MOIS' ? '2026-11' : '2026-T4', type, mois: type === 'MOIS' ? ['2026-11'] : ['2026-10', '2026-11', '2026-12'],
  structure: BILAN.structures[0]!,
  parSource: [{ source: 'VENTE', paiements: 2, encaisseGnf: 200_000, rembourseGnf: 0, commissionGnf: 0 }],
  parMois: (type === 'MOIS' ? ['2026-11'] : ['2026-10', '2026-11', '2026-12']).map((mois) => ({ mois, provisoire: false, ...C(0) })),
  parJour: type === 'MOIS' ? [{ jour: '2026-11-05', encaisseGnf: 200_000, rembourseGnf: 0, commissionGnf: 0, paiements: 2 }] : [],
});

function monter(bilan: BilanStructuresView = BILAN) {
  const service = {
    bilans: vi.fn(() => of({ success: true, data: bilan })),
    bilanStructure: vi.fn((_id: string, periode: string) => of({ success: true, data: DETAIL(periode.includes('-T') ? 'TRIMESTRE' : 'MOIS') })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [BilansAdminComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: ArgentService, useValue: service },
      { provide: AuthService, useValue: { user: signal(null), currentUser: signal(null) } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const f = TestBed.createComponent(BilansAdminComponent);
  f.detectChanges();
  return { f, c: f.componentInstance, el: f.nativeElement as HTMLElement, service };
}

describe('la periode du bilan', () => {
  it('par defaut, le mois dernier ; en janvier, decembre de l annee passee', () => {
    expect(choixParDefaut(new Date('2026-12-31T12:00:00Z'))).toEqual({ type: 'MOIS', annee: 2026, mois: 11, trimestre: 4 });
    expect(choixParDefaut(new Date('2027-01-03T12:00:00Z'))).toEqual({ type: 'MOIS', annee: 2026, mois: 12, trimestre: 4 });
  });

  it('un mois, un trimestre, une annee', () => {
    expect(periodeChoisie({ type: 'MOIS', annee: 2026, mois: 3, trimestre: 1 })).toBe('2026-03');
    expect(periodeChoisie({ type: 'TRIMESTRE', annee: 2026, mois: 3, trimestre: 4 })).toBe('2026-T4');
    expect(periodeChoisie({ type: 'ANNEE', annee: 2026, mois: 3, trimestre: 4 })).toBe('2026');
  });
});

describe('les bilans des structures (super admin)', () => {
  it("s'ouvre sur le mois dernier et liste les structures, le plus a reverser en tete", () => {
    const { c, el, service } = monter();
    expect(service.bilans).toHaveBeenCalledWith(periodeChoisie(choixParDefaut(new Date())));
    expect(c.periode()).toBe(periodeChoisie(choixParDefaut(new Date())));
    const noms = Array.from(el.querySelectorAll('[data-structure]')).map((l) => l.getAttribute('data-structure'));
    expect(noms).toEqual(['ph-1', 'ph-2', 'cl-1']);
  });

  it('un trimestre, puis une annee, relisent le bilan', () => {
    const { c, service } = monter();
    c.choisirType('TRIMESTRE');
    c.choisirTrimestre(4);
    c.choisirAnnee(2026);
    expect(service.bilans).toHaveBeenLastCalledWith('2026-T4');
    c.choisirType('ANNEE');
    expect(service.bilans).toHaveBeenLastCalledWith('2026');
  });

  it('un type ne montre que ses structures, et son total', () => {
    const { c, f, el } = monter();
    (el.querySelector('[data-type="PHARMACIE"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(c.structuresAffichees().map((s) => s.idStructure)).toEqual(['ph-1', 'ph-2']);
    expect(c.totalAffiche()?.aReverserGnf).toBe(250_000);
    expect(el.querySelectorAll('[data-structure]').length).toBe(2);
    (el.querySelector('[data-type="TOUTES"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(c.totalAffiche()?.aReverserGnf).toBe(300_000);
  });

  it('une structure ouvre son detail : par origine et par jour pour un mois', () => {
    const { f, el, service } = monter();
    (el.querySelector('[data-structure="ph-1"]') as HTMLElement).click();
    f.detectChanges();
    expect(service.bilanStructure).toHaveBeenCalledWith('ph-1', periodeChoisie(choixParDefaut(new Date())));
    expect(el.querySelector('[data-role="par-source"]')).not.toBeNull();
    expect(el.querySelector('[data-role="par-jour"]')).not.toBeNull();
    expect(el.querySelector('[data-role="par-mois"]')).toBeNull();
  });

  it('sur un trimestre, le detail est par mois', () => {
    const { c, f, el } = monter();
    c.choisirType('TRIMESTRE');
    f.detectChanges();
    (el.querySelector('[data-structure="ph-1"]') as HTMLElement).click();
    f.detectChanges();
    expect(el.querySelectorAll('[data-role="par-mois"] tbody tr').length).toBe(3);
    expect(el.querySelector('[data-role="par-jour"]')).toBeNull();
  });

  it('un bilan provisoire le dit', () => {
    const { el } = monter({ ...BILAN, provisoire: true });
    expect(el.querySelector('[data-role="provisoire"]')).not.toBeNull();
  });

  it('un numero de reversement manquant se voit', () => {
    const { el } = monter();
    expect(el.querySelector('[data-structure="ph-2"] [data-role="sans-numero"]')).not.toBeNull();
    expect(el.querySelector('[data-structure="ph-1"] [data-role="sans-numero"]')).toBeNull();
  });

  it('chaque texte existe en francais et en anglais', () => {
    const cles = ['TITRE', 'SOUS_TITRE', 'PERIODE', 'MOIS', 'TRIMESTRE', 'ANNEE', 'TOUTES', 'PROVISOIRE', 'VIDE', 'CHARGEMENT_ERR',
      'PAIEMENTS', 'ENCAISSE', 'REMBOURSE', 'COMMISSION', 'REGULARISATION', 'A_REVERSER', 'STRUCTURE', 'NUMERO', 'SANS_NUMERO',
      'DETAIL', 'PAR_SOURCE', 'PAR_MOIS', 'PAR_JOUR', 'SOURCE_VENTE', 'SOURCE_VISITE', 'SOURCE_COMMANDE', 'FERMER', 'EXCLUS', 'LECTURE_SEULE'];
    for (const langue of [fr, en] as unknown as Array<Record<string, Record<string, string>>>) {
      for (const cle of cles) expect(langue['BILANS']![cle], cle).toBeTruthy();
    }
    for (const langue of [fr, en] as unknown as Array<Record<string, Record<string, Record<string, string>>>>) {
      expect(langue['ADMIN']!['NAV_BILANS']).toBeTruthy();
      for (const cle of ['BILAN_STRUCTURES', 'BILAN_STRUCTURE']) expect(langue['EXPORT']!['DOC']![cle], cle).toBeTruthy();
      for (const cle of ['ENCAISSE_GNF', 'REMBOURSE_GNF', 'COMMISSION_GNF', 'REGULARISATION_GNF', 'A_REVERSER_GNF', 'NOMBRE_PAIEMENTS', 'NUMERO_REVERSEMENT', 'MOIS', 'JOUR', 'ORIGINE']) {
        expect(langue['EXPORT']!['COL']![cle], cle).toBeTruthy();
      }
    }
  });
});
