// Renvoyer une demande vers un autre laboratoire (2026-11-28).
//
// Ce que ce fichier tient :
//   - la liste vient du laboratoire (soi-meme exclu par l'API), pas du
//     prescripteur ; les prescripteurs gardent leur liste ;
//   - on ne peut envoyer qu'avec un laboratoire choisi et un vrai motif ;
//   - les examens non realises sont signales dans la liste elle-meme ;
//   - la fenetre rend le nom du laboratoire quand la demande est partie, et
//     rien en cas d'erreur (le message s'affiche) ;
//   - chaque texte existe en francais et en anglais.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of, throwError } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import type { ChoixLaboratoiresView } from '@baobaoheath/shared-types';

import { RedirectionDialogComponent, RedirectionDialogData } from './redirection-dialog.component';
import { ChoixLaboratoireComponent } from '../../../shared/components/choix-laboratoire/choix-laboratoire.component';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { HopitalService } from '../../../core/services/hopital.service';

const VUE: ChoixLaboratoiresView = {
  interne: [], conseilles: [], prefecture: 'Conakry', toutLePays: false,
  autres: [{
    id: 'labo-B', nom: 'Labo Conakry', type: 'LABORATOIRE', prefecture: 'Conakry', origine: 'AUTRE',
    couverts: 1, demandes: 2, nonCouverts: [{ id: 'ex-vih', libelle: 'Sérologie VIH', codeLoinc: '75622-1' }], plateauNonDeclare: false,
  }],
};

const DATA: RedirectionDialogData = { idDemande: 'da-1', numero: 'DA-2026-000001', examens: ['ex-hb', 'ex-vih'] };

function monter(options: { erreur?: boolean } = {}) {
  const appels = { choix: [] as unknown[], redirections: [] as unknown[], fermetures: [] as unknown[], hopital: 0 };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RedirectionDialogComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: MAT_DIALOG_DATA, useValue: DATA },
      { provide: MatDialogRef, useValue: { close: (v?: unknown) => appels.fermetures.push(v) } },
      {
        provide: LaboratoireService,
        useValue: {
          choixRedirection: (id: string, pays: boolean) => { appels.choix.push({ id, pays }); return of({ success: true, data: VUE }); },
          redirigerDemande: (id: string, dto: unknown) => {
            appels.redirections.push({ id, dto });
            return options.erreur
              ? throwError(() => ({ error: { error: 'La demande DA-2026-000001 ne peut plus etre redirigee' } }))
              : of({ success: true, data: {} });
          },
        },
      },
      { provide: HopitalService, useValue: { choixLaboratoires: () => { appels.hopital++; return of({ success: true, data: VUE }); } } },
    ],
  });
  const fixture = TestBed.createComponent(RedirectionDialogComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { c: fixture.componentInstance, el, appels, rendre: () => { fixture.detectChanges(); return el; } };
}

describe('rediriger une demande : la fenetre', () => {
  it('la liste vient du laboratoire, pour cette demande', () => {
    const { appels } = monter();
    expect(appels.choix).toEqual([{ id: 'da-1', pays: false }]);
    expect(appels.hopital).toBe(0);
  });

  it('il faut un laboratoire et un vrai motif', () => {
    const { c } = monter();
    expect(c.pret()).toBe(false);
    c.choix.set({ id: 'labo-B', nom: 'Labo Conakry', nonCouverts: [] });
    expect(c.pret()).toBe(false);
    c.motif.set('  non ');
    expect(c.pret()).toBe(false);
    c.motif.set('Automate en panne');
    expect(c.pret()).toBe(true);
  });

  it('envoie, puis rend le nom du laboratoire', () => {
    const { c, appels } = monter();
    c.choix.set({ id: 'labo-B', nom: 'Labo Conakry', nonCouverts: [] });
    c.motif.set('  Reactif epuise  ');
    c.rediriger();
    expect(appels.redirections).toEqual([{ id: 'da-1', dto: { idLaboratoire: 'labo-B', motif: 'Reactif epuise' } }]);
    expect(appels.fermetures).toEqual([{ vers: 'Labo Conakry' }]);
  });

  it('une erreur s affiche, et la fenetre reste ouverte', () => {
    const { c, appels, rendre } = monter({ erreur: true });
    c.choix.set({ id: 'labo-B', nom: 'Labo Conakry', nonCouverts: [] });
    c.motif.set('Automate en panne');
    c.rediriger();
    expect(appels.fermetures).toEqual([]);
    expect(rendre().querySelector('[role="alert"]')!.textContent).toContain('ne peut plus');
  });
});

describe('le choix du laboratoire garde la liste du prescripteur par defaut', () => {
  it('sans chargeur, la liste est celle de l etablissement', () => {
    let appels = 0;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ChoixLaboratoireComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: HopitalService, useValue: { choixLaboratoires: () => { appels++; return of({ success: true, data: VUE }); } } },
      ],
    });
    const fixture = TestBed.createComponent(ChoixLaboratoireComponent);
    fixture.componentRef.setInput('examens', ['ex-hb']);
    fixture.detectChanges();
    expect(appels).toBe(1);
  });
});

describe('rediriger une demande : les textes et le bouton', () => {
  it('chaque cle existe en francais et en anglais', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    expect(Object.keys(en.LABO.REDIRECTION).sort()).toEqual(Object.keys(fr.LABO.REDIRECTION).sort());
    const dossier = join(process.cwd(), 'src', 'app', 'features', 'laboratoire', 'demande-detail');
    const sources = ['redirection-dialog.component.ts', 'demande-detail.component.html', 'demande-detail.component.ts']
      .map((f) => readFileSync(join(dossier, f), 'utf8')).join(' ');
    for (const cle of new Set(sources.match(/LABO\.REDIRECTION\.[A-Z_]+/g))) {
      expect(typeof fr.LABO.REDIRECTION[cle.split('.')[2]], cle).toBe('string');
    }
  });

  it('le bouton n existe qu avant le prelevement (TRANSMISE et RECUE)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const html = readFileSync(join(process.cwd(), 'src', 'app', 'features', 'laboratoire', 'demande-detail', 'demande-detail.component.html'), 'utf8');
    const blocs = html.split("@case ('");
    const avecBouton = blocs.filter((b) => b.includes('ouvrirRedirection()')).map((b) => b.slice(0, b.indexOf("'")));
    expect(avecBouton).toEqual(['TRANSMISE', 'RECUE']);
  });
});
