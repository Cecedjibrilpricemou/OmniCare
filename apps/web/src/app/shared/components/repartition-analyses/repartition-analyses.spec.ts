// Repartir une prescription entre deux laboratoires de la plateforme
// (2026-11-23).
//
// Ce que ce fichier tient :
//   - le premier laboratoire garde ce qu'il sait faire, l'autre recoit le
//     reste ; un envoi vide est ecarte ; « tout envoyer » garde l'ancien
//     comportement ;
//   - la fenetre ne repartit pas vers le meme laboratoire, et rend le choix ;
//   - deux listes de laboratoires ouvertes a la fois ne partagent pas leurs
//     boutons radio ;
//   - chaque cle existe en francais et en anglais.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { of } from 'rxjs';
import { vi } from 'vitest';

import {
  RepartitionAnalysesDialogComponent, envoisPour, type RepartitionAnalysesData,
} from './repartition-analyses-dialog.component';
import { ChoixLaboratoireComponent, type ChoixLaboratoire } from '../choix-laboratoire/choix-laboratoire.component';
import { HopitalService } from '../../../core/services/hopital.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
  toggle(): void {}
}

const PCR = { id: 'e-pcr', libelle: 'PCR', codeLoinc: '1' };
const DONKA: ChoixLaboratoire = { id: 'donka', nom: 'CHU Donka', nonCouverts: [PCR] };
const PRIVE: ChoixLaboratoire = { id: 'prive', nom: 'Labo Ratoma', nonCouverts: [] };
const IDS = ['e-nfs', 'e-pcr', 'e-gly'];

describe('les envois', () => {
  it('le premier laboratoire garde ce qu il sait faire, l autre recoit le reste', () => {
    expect(envoisPour(IDS, DONKA, { mode: 'repartir', autre: PRIVE })).toEqual([
      { idLaboratoire: 'donka', idsExamens: ['e-nfs', 'e-gly'] },
      { idLaboratoire: 'prive', idsExamens: ['e-pcr'] },
    ]);
  });

  it('si le premier ne fait aucun examen, tout part vers l autre', () => {
    const rien: ChoixLaboratoire = { ...DONKA, nonCouverts: IDS.map((id) => ({ id, libelle: id, codeLoinc: id })) };
    expect(envoisPour(IDS, rien, { mode: 'repartir', autre: PRIVE })).toEqual([{ idLaboratoire: 'prive', idsExamens: IDS }]);
  });

  it('« tout envoyer » : une seule demande, comme avant', () => {
    expect(envoisPour(IDS, DONKA, { mode: 'tout' })).toEqual([{ idLaboratoire: 'donka', idsExamens: IDS }]);
  });
});

describe('la fenetre de repartition', () => {
  function monter() {
    TestBed.resetTestingModule();
    const fermer = vi.fn();
    const data: RepartitionAnalysesData = { labo: DONKA, idsExamens: IDS };
    TestBed.configureTestingModule({
      imports: [RepartitionAnalysesDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: fermer } },
        { provide: I18nService, useClass: I18nMaquette },
        { provide: HopitalService, useValue: { choixLaboratoires: vi.fn(() => of({ data: { interne: [], conseilles: [], autres: [], prefecture: 'Conakry', toutLePays: false } })) } },
      ],
    });
    const fixture = TestBed.createComponent(RepartitionAnalysesDialogComponent);
    fixture.detectChanges();
    return { fixture, c: fixture.componentInstance, fermer };
  }

  it('cherche un laboratoire pour les seuls examens manquants', () => {
    const { c } = monter();
    expect(c.idsManquants).toEqual(['e-pcr']);
    expect(c.restent).toBe(2);
  });

  it('refuse de repartir vers le meme laboratoire', () => {
    const { c, fermer } = monter();
    c.autre.set(DONKA);
    expect(c.valide()).toBe(false);
    c.repartir();
    expect(fermer).not.toHaveBeenCalled();
  });

  it('rend le laboratoire choisi, ou « tout envoyer », ou rien', () => {
    const { c, fermer } = monter();
    c.autre.set(PRIVE);
    c.repartir();
    expect(fermer).toHaveBeenLastCalledWith({ mode: 'repartir', autre: PRIVE });
    c.toutEnvoyer();
    expect(fermer).toHaveBeenLastCalledWith({ mode: 'tout' });
    c.annuler();
    expect(fermer).toHaveBeenLastCalledWith();
  });
});

describe('deux listes de laboratoires ouvertes a la fois', () => {
  it('ne partagent pas leurs boutons radio', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ChoixLaboratoireComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: I18nService, useClass: I18nMaquette },
        { provide: HopitalService, useValue: { choixLaboratoires: vi.fn(() => of({ data: null })) } },
      ],
    });
    const a = TestBed.createComponent(ChoixLaboratoireComponent);
    const b = TestBed.createComponent(ChoixLaboratoireComponent);
    a.componentRef.setInput('examens', []);
    b.componentRef.setInput('examens', []);
    expect(a.componentInstance.groupeRadio).not.toBe(b.componentInstance.groupeRadio);
  });
});

describe('les textes', () => {
  it('chaque cle existe en francais et en anglais', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'components', 'repartition-analyses', 'repartition-analyses-dialog.component.html'), 'utf8');
    const cles = [...new Set(source.match(/LABO\.REPARTITION\.[A-Z_]+/g))];
    expect(cles.length).toBeGreaterThanOrEqual(8);
    cles.push('HOPITAL.DETAIL.DA_SUCCESS_REPARTIE');
    for (const lg of ['fr', 'en']) {
      const d = JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
      for (const cle of cles) {
        const v = cle.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], d);
        expect(typeof v, `${lg} ${cle}`).toBe('string');
      }
    }
  });
});
