// La releve des equipes de soins (lot 8b, 2026-12-04) : ecrire celle de sa
// garde, lire celle de la garde precedente, « pris connaissance » ; les heures
// des equipes pour l'administrateur.
import { Type, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ReleveEquipeView, RelevesSejourView, ReleveView } from '@baobaoheath/shared-types';

import { EquipesSoinsComponent } from './equipes-soins.component';
import { ReleveEquipeComponent } from './releve-equipe.component';
import { RelevePatientComponent } from './releve-patient.component';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const RELEVE = (p: Partial<ReleveView> = {}): ReleveView => ({
  id: 'rl-1', equipe: 'NUIT', debutEquipe: '2026-12-05T19:00:00.000Z', texte: 'Nuit calme', auteur: 'Fanta Sylla',
  creeLe: '2026-12-06T06:40:00.000Z', lectures: 0, luParMoi: false, ...p,
});
const GARDE = { equipe: 'JOUR' as const, debut: '2026-12-06T07:00:00.000Z', fin: '2026-12-06T19:00:00.000Z' };

function monter<T>(composant: Type<T>, hospi: Record<string, unknown>, entrees: Record<string, unknown> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [composant],
    providers: [
      provideZonelessChangeDetection(),
      { provide: HospitalisationService, useValue: hospi },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(composant);
  for (const [k, v] of Object.entries(entrees)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
}

describe('la releve d un patient', () => {
  const vue = (p: Partial<RelevesSejourView> = {}): RelevesSejourView => ({ garde: GARDE, aEcrire: true, releves: [RELEVE()], ...p });

  it('s ecrit pour la garde en cours, texte nettoye', () => {
    const hospi = {
      releves: vi.fn(() => of({ success: true, data: vue() })),
      ecrireReleve: vi.fn(() => of({ success: true, data: vue({ aEcrire: false }) })),
      prendreConnaissance: vi.fn(),
    };
    const { c, el } = monter(RelevePatientComponent, hospi, { idSejour: 'ho-2' });
    expect(hospi.releves).toHaveBeenCalledWith('ho-2');
    expect(el.querySelector('[data-role="texte"]')).not.toBeNull();
    c.texte.set('  RAS  ');
    c.ecrire();
    expect(hospi.ecrireReleve).toHaveBeenCalledWith('ho-2', { texte: 'RAS' });
    expect(c.vue()?.aEcrire).toBe(false);
  });

  it('deja ecrite : pas de formulaire ; pris connaissance une fois', () => {
    const hospi = {
      releves: vi.fn(() => of({ success: true, data: vue({ aEcrire: false }) })),
      ecrireReleve: vi.fn(),
      prendreConnaissance: vi.fn(() => of({ success: true, data: { lu: true } })),
    };
    const { c, el } = monter(RelevePatientComponent, hospi, { idSejour: 'ho-2' });
    expect(el.querySelector('[data-role="deja-ecrite"]')).not.toBeNull();
    c.lu(c.vue()!.releves[0]);
    expect(hospi.prendreConnaissance).toHaveBeenCalledWith('rl-1');
    expect(c.vue()!.releves[0]).toMatchObject({ luParMoi: true, lectures: 1 });
    c.lu(c.vue()!.releves[0]);
    expect(hospi.prendreConnaissance).toHaveBeenCalledTimes(1);
  });
});

describe('la releve de l equipe precedente', () => {
  const LISTE: ReleveEquipeView[] = [
    { idSejour: 'ho-2', patient: { prenom: 'Moussa', nom: 'Camara' }, lit: '101-A', service: 'Medecine', releve: RELEVE(),
      nonFaits: [{ libelle: 'Ceftriaxone 1 g', prevueLe: '2026-12-06T06:00:00.000Z', motif: null }] },
    { idSejour: 'ho-3', patient: { prenom: 'Awa', nom: 'Diallo' }, lit: null, service: null, releve: null, nonFaits: [] },
  ];

  it('montre la releve et les soins pas faits ; un patient sans rien ne s affiche pas', () => {
    const hospi = { releveEquipe: vi.fn(() => of({ success: true, data: LISTE })), prendreConnaissance: vi.fn(() => of({ success: true, data: { lu: true } })) };
    const { c, el } = monter(ReleveEquipeComponent, hospi);
    expect(el.querySelectorAll('[data-sejour]').length).toBe(1);
    expect(el.querySelector('[data-sejour="ho-2"] [data-role="non-faits"]')?.textContent).toContain('RELEVE.JAMAIS_NOTE');
    expect(c.aLire(c.patients()[0])).toBe(true);
    (el.querySelector('[data-action="lu"]') as HTMLButtonElement).click();
    expect(hospi.prendreConnaissance).toHaveBeenCalledWith('rl-1');
    expect(c.patients()[0].releve?.luParMoi).toBe(true);
  });

  it('rien a lire : rien d affiche', () => {
    const { el } = monter(ReleveEquipeComponent, { releveEquipe: vi.fn(() => of({ success: true, data: [LISTE[1]] })) });
    expect(el.querySelector('[data-role="releve-equipe"]')).toBeNull();
  });
});

describe('les heures des equipes', () => {
  it('le jour avant la nuit, puis enregistre', () => {
    const hospi = {
      equipes: vi.fn(() => of({ success: true, data: { debutJour: 6, debutNuit: 18, actuelle: GARDE, precedente: GARDE } })),
      enregistrerEquipes: vi.fn(() => of({ success: true, data: null })),
    };
    const { c } = monter(EquipesSoinsComponent, hospi);
    expect([c.debutJour(), c.debutNuit()]).toEqual([6, 18]);
    c.debutJour.set(20);
    expect(c.valide()).toBe(false);
    c.enregistrer();
    expect(hospi.enregistrerEquipes).not.toHaveBeenCalled();
    c.debutJour.set(8);
    c.debutNuit.set(20);
    c.enregistrer();
    expect(hospi.enregistrerEquipes).toHaveBeenCalledWith({ debutJour: 8, debutNuit: 20 });
  });
});
