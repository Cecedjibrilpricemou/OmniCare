// L'accueil du directeur, lot 1 du tableau de bord (2026-12-14).
//
// Ce que ce fichier tient :
//   - le mois en cours a l'ouverture ; un autre choix recharge ;
//   - les chiffres et leur evolution (une fleche et un signe) ;
//   - la case des lits n'existe que pour un etablissement qui a des lits ;
//   - les quatre graphiques, et leurs noms ;
//   - un etablissement sans tableau (403) garde l'accueil d'avant ;
//   - chaque cle existe en francais et en anglais.
import { LOCALE_ID, provideZonelessChangeDetection, signal } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TableauDeBordCliniqueView } from '@baobaoheath/shared-types';

import { AdminStructureDashboardComponent } from './dashboard.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

registerLocaleData(localeFr);

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, p?: Record<string, unknown>): string { return p ? `${cle} ${JSON.stringify(p)}` : cle; }
}

const DECEMBRE: TableauDeBordCliniqueView = {
  periode: 'MOIS', dateDebut: '2026-12-01T00:00:00.000Z', dateFin: '2027-01-01T00:00:00.000Z', pas: 'JOUR',
  patients: { recus: 30, visites: 42, nouveaux: 12, recusAvant: 20, visitesAvant: 25, nouveauxAvant: 15 },
  consultations: { cabinet: 18, enLigne: 2, totalAvant: 0 },
  lits: { total: 12, horsService: 2, occupes: 7, sejoursEnCours: 7 },
  recettes: { encaisseGnf: 900000, encaisseAvantGnf: 600000 },
  demandesEnAttente: 4,
  serie: Array.from({ length: 31 }, (_, i) => ({
    debut: new Date(Date.UTC(2026, 11, i + 1)).toISOString(), nouveaux: i === 2 ? 3 : 0, revenus: i === 2 ? 5 : 0,
  })),
  activite: [{ categorie: 'CONSULTATION', nombre: 20 }, { categorie: 'EXAMEN', nombre: 6 }, { categorie: 'HOSPITALISATION', nombre: 9 }],
  ages: [
    { tranche: '0-4', femmes: 1, hommes: 2 }, { tranche: '5-14', femmes: 0, hommes: 0 }, { tranche: '15-24', femmes: 3, hommes: 1 },
    { tranche: '25-49', femmes: 10, hommes: 6 }, { tranche: '50-64', femmes: 2, hommes: 2 }, { tranche: '65+', femmes: 1, hommes: 0 },
  ],
  nonRenseignes: 2,
};

const STATS = { structure: { id: 's1', nom: 'Clinique Essai', type: 'CLINIQUE', prefecture: 'Conakry' }, totalAgents: 8, totalConsultations: 100, totalPatients: 50 };

function monter(vue: TableauDeBordCliniqueView | 'interdit' = DECEMBRE) {
  const api = {
    get: vi.fn((u: string, params?: Record<string, string>) => {
      if (u === '/admin-structure/stats') return of({ success: true, data: STATS });
      if (vue === 'interdit') return throwError(() => ({ status: 403 }));
      return of({ success: true, data: { ...vue, periode: params?.['periode'] ?? 'MOIS' } });
    }),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AdminStructureDashboardComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: LOCALE_ID, useValue: 'fr' },
      { provide: ApiService, useValue: api },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(AdminStructureDashboardComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, api };
}

describe('le tableau de bord du directeur', () => {
  it('ouvre sur le mois en cours ; une autre periode recharge', () => {
    const { api, fixture, el } = monter();
    const aujourdhui = new Date().toISOString().slice(0, 10);
    expect(api.get).toHaveBeenCalledWith('/admin-structure/tableau-de-bord', { periode: 'MOIS', date: aujourdhui });
    el.querySelector<HTMLButtonElement>('[data-periode="ANNEE"]')!.click();
    fixture.detectChanges();
    expect(api.get).toHaveBeenLastCalledWith('/admin-structure/tableau-de-bord', { periode: 'ANNEE', date: aujourdhui });
  });

  it('les chiffres et leur evolution', () => {
    const { el, c } = monter();
    const recus = el.querySelector('[data-role="patients-recus"]')!;
    expect(recus.textContent).toContain('30');
    expect(recus.querySelector('[data-role="evolution"]')!.textContent).toContain('+50 %');
    expect(recus.querySelector('.pi-arrow-up-right')).not.toBeNull();
    const nouveaux = el.querySelector('[data-role="nouveaux"]')!;
    expect(nouveaux.querySelector('[data-role="evolution"]')!.textContent).toContain('-20 %');
    expect(nouveaux.querySelector('.pi-arrow-down-right')).not.toBeNull();
    // Pas de base le mois d'avant : pas d'evolution inventee.
    expect(el.querySelector('[data-role="consultations"] [data-role="evolution"]')).toBeNull();
    expect(el.querySelector('[data-role="consultations"]')!.textContent).toContain('20');
    expect(c.evolutions()!.recettes).toBe(50);
    expect(el.querySelector('[data-role="demandes"]')!.textContent).toContain('4');
    expect(el.querySelector('[data-role="libelle-periode"]')!.textContent!.toLowerCase()).toContain('décembre 2026');
  });

  it('les lits : occupes sur les lits en service, et le taux', () => {
    const { el, c } = monter();
    expect(c.occupation()).toEqual({ total: 12, horsService: 2, occupes: 7, sejoursEnCours: 7, enService: 10, taux: 70 });
    const lits = el.querySelector('[data-role="lits"]')!;
    expect(lits.textContent).toContain('7');
    expect(lits.querySelector('[role="meter"]')!.getAttribute('aria-valuenow')).toBe('70');
    expect(lits.querySelector('[data-role="hors-service"]')).not.toBeNull();
  });

  it('sans lits, pas de case des lits', () => {
    const { el } = monter({ ...DECEMBRE, lits: null });
    expect(el.querySelector('[data-role="lits"]')).toBeNull();
  });

  it('les quatre graphiques, avec des noms en clair', () => {
    const { el, c } = monter();
    for (const g of ['visites', 'mode', 'activite', 'ages']) {
      expect(el.querySelector(`[data-role="graphique-${g}"]`), g).not.toBeNull();
    }
    expect(c.pointsVisites()[2]!.valeurs).toEqual([5, 3]);
    // La maquette rend la cle : une categorie sans traduction garde son code.
    expect(c.lignesActivite().map((l) => l.libelle)).toEqual([
      'CONSULTATION', 'ADMIN_STRUCTURE.FINANCES.EXAMENS', 'ADMIN_STRUCTURE.DASHBOARD.CAT_HOSPITALISATION',
    ]);
    expect(c.lignesAges()[3]).toEqual({ libelle: 'ADMIN_STRUCTURE.DASHBOARD.ANS {"tranche":"25-49"}', gauche: 10, droite: 6 });
    expect(el.querySelector('[data-role="non-renseignes"]')).not.toBeNull();
  });

  it('un etablissement sans tableau garde l accueil d avant', () => {
    const { el } = monter('interdit');
    expect(el.querySelector('.bb-tdb__activite')).toBeNull();
    expect(el.querySelector('[data-role="erreur"]')).toBeNull();
    expect(el.querySelector('.bb-stats')).not.toBeNull();
  });
});

describe('les traductions du tableau de bord', () => {
  it('chaque cle existe en francais et en anglais', () => {
    const dossier = join(process.cwd(), 'src/app/shared/i18n');
    const source = readFileSync(join(process.cwd(), 'src/app/features/admin-structure/dashboard/dashboard.component.html'), 'utf-8')
      + readFileSync(join(process.cwd(), 'src/app/features/admin-structure/dashboard/dashboard.component.ts'), 'utf-8');
    const cles = [...new Set([...source.matchAll(/ADMIN_STRUCTURE\.DASHBOARD\.([A-Z_]+)(?=['"`])/g)].map((m) => m[1]!))];
    expect(cles.length).toBeGreaterThan(20);
    for (const langue of ['fr', 'en']) {
      const d = JSON.parse(readFileSync(join(dossier, `${langue}.json`), 'utf-8'))['ADMIN_STRUCTURE']['DASHBOARD'];
      for (const cle of [...cles, 'CAT_MEDICAMENT', 'CAT_HOSPITALISATION']) {
        expect(typeof d[cle], `${langue} ADMIN_STRUCTURE.DASHBOARD.${cle}`).toBe('string');
      }
    }
  });
});
