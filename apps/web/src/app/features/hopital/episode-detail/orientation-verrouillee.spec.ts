// Lot O2 (2026-12-05) : un seul medecin responsable a la fois.
//
// Ce que ce fichier tient :
//   - la fenetre « Changer de medecin » ne propose pas le medecin actuel et
//     exige un motif ; « Annuler l'orientation » ne demande que le motif ;
//   - la fiche d'un patient oriente montre le verrou, et seulement les gestes
//     que la personne connectee a le droit de faire ;
//   - consultation commencee : la fiche le dit ;
//   - le chemin du medecin responsable est affiche ;
//   - le medecin passe la main depuis ses orientations, et le patient quitte
//     sa liste.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { DroitsOrientationView, EpisodeSoinsView, OrientationMedecinView } from '@baobaoheath/shared-types';

import { EpisodeDetailComponent } from './episode-detail.component';
import { OrientationsComponent } from '../../medecin/orientations/orientations.component';
import {
  OrientationDialogComponent, OrientationDialogData,
} from '../../../shared/components/orientation-dialog/orientation-dialog.component';
import { HopitalService } from '../../../core/services/hopital.service';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { MedecinService } from '../../../core/services/medecin.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';

const t = (cle: string, p?: Record<string, string>) => TestBed.inject(I18nService).t(cle, p);

const A = { id: 'med-a', prenom: 'Amadou', nom: 'Barry', role: 'MEDECIN' as const };
const B = { id: 'med-b', prenom: 'Fanta', nom: 'Sylla', role: 'MEDECIN' as const };
const MEDECINS = [{ ...A, specialite: null }, { ...B, specialite: null, service: { id: 's1', nom: 'Pediatrie' } }];

function episode(droits: Partial<DroitsOrientationView> = {}, extra: Partial<EpisodeSoinsView> = {}): EpisodeSoinsView {
  return {
    id: 'ep-1', numero: 'EP-2026-000001', motif: 'Fievre', service: 'Pediatrie', statut: 'EN_COURS', notes: null,
    ouvertLe: '2026-12-05T08:00:00Z', closLe: null,
    patient: { id: 'p1', prenom: 'Awa', nom: 'Diallo', sexe: 'F', dateNaissance: '2019-01-01', telephone: '620000000' },
    structure: { id: 's', nom: 'Clinique Ymba', type: 'CLINIQUE', prefecture: 'Conakry' },
    ouvertPar: { id: 'agent-1', prenom: 'Kadiatou', nom: 'Toure', role: 'AGENT_ACCUEIL' },
    responsable: A, demandesAnalyse: [], rendezVous: [], nbConsultations: 0,
    orientations: [
      { id: 'o1', type: 'ORIENTEE', le: '2026-12-05T08:10:00Z', medecin: A, precedent: null, par: { id: 'agent-1', prenom: 'Kadiatou', nom: 'Toure', role: 'AGENT_ACCUEIL' }, motif: null, service: 'Pediatrie' },
      { id: 'o2', type: 'CHANGEE', le: '2026-12-05T09:00:00Z', medecin: A, precedent: B, par: { id: 'dir-1', prenom: 'Mariama', nom: 'Bah', role: 'ADMIN_STRUCTURE' }, motif: 'Dr Sylla absente', service: 'Pediatrie' },
    ],
    droitsOrientation: { orienter: false, changer: true, annuler: true, consultationCommencee: false, ...droits },
    ...extra,
  } as EpisodeSoinsView;
}

describe('orientation : la fenetre', () => {
  function monter(data: OrientationDialogData) {
    const appels = { changer: [] as unknown[], annuler: [] as unknown[], fermetures: [] as unknown[] };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [OrientationDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: (v?: unknown) => appels.fermetures.push(v) } },
        {
          provide: HopitalService,
          useValue: {
            listerMedecins: () => of({ success: true, data: MEDECINS }),
            changerMedecin: (id: string, dto: unknown) => { appels.changer.push({ id, dto }); return of({ success: true, data: episode() }); },
            annulerOrientation: (id: string, dto: unknown) => { appels.annuler.push({ id, dto }); return of({ success: true, data: episode() }); },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(OrientationDialogComponent);
    fixture.detectChanges();
    return { c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, appels };
  }

  it('changer : le medecin actuel n est pas propose, et le motif est exige', () => {
    const { c, el, appels } = monter({ mode: 'changer', idEpisode: 'ep-1', numero: 'EP-1', actuel: A });
    expect(el.querySelector('[data-role="actuel"]')!.textContent).toContain('Dr Amadou Barry');
    expect(c.options().map((o) => o.valeur)).toEqual(['med-b']);
    c.choisi.set('med-b');
    expect(c.pret()).toBe(false);
    c.motif.set('Dr Barry absent');
    expect(c.pret()).toBe(true);
    c.valider();
    expect(appels.changer).toEqual([{ id: 'ep-1', dto: { idMedecin: 'med-b', motif: 'Dr Barry absent' } }]);
    expect(appels.fermetures).toHaveLength(1);
  });

  it('annuler : seulement le motif, aucune liste de medecins', () => {
    const { c, el, appels } = monter({ mode: 'annuler', idEpisode: 'ep-1', numero: 'EP-1', actuel: A });
    expect(el.querySelector('app-liste-recherche')).toBeNull();
    c.motif.set('ok');
    expect(c.pret()).toBe(false);
    c.motif.set('Erreur de service');
    c.valider();
    expect(appels.annuler).toEqual([{ id: 'ep-1', dto: { motif: 'Erreur de service' } }]);
    expect(appels.changer).toEqual([]);
  });
});

describe('orientation : la fiche de la visite', () => {
  function monter(ep: EpisodeSoinsView, role = 'AGENT_ACCUEIL') {
    const ouvertures: unknown[] = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [EpisodeDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'ep-1' } } } },
        {
          provide: HopitalService,
          useValue: {
            getEpisode: () => of({ success: true, data: ep }),
            listerMedecins: () => of({ success: true, data: MEDECINS }),
            listerServices: () => of({ success: true, data: [] }),
            listerExamens: () => of({ success: true, data: [] }),
            actesFacturables: () => of({ success: true, data: [] }),
            factureVisite: () => of({ success: true, data: null }),
          },
        },
        { provide: LaboratoireService, useValue: {} },
        { provide: AuthService, useValue: { currentUser: signal({ id: 'agent-1', role }) } },
        { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn(), info() {}, warning() {} } },
      ],
    });
    // Le composant importe MatDialogModule, qui fournit son propre MatDialog :
    // seul overrideProvider le remplace.
    TestBed.overrideProvider(MatDialog, { useValue: { open: (_c: unknown, cfg: unknown) => { ouvertures.push(cfg); return { afterClosed: () => of(undefined) }; } } });
    const fixture = TestBed.createComponent(EpisodeDetailComponent);
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.ouvrir('orientation');
    fixture.detectChanges();
    return { c, el: fixture.nativeElement as HTMLElement, ouvertures };
  }

  it('patient oriente : le verrou, et les deux gestes pour qui a oriente', () => {
    const { el, ouvertures } = monter(episode());
    expect(el.querySelector('[data-role="verrou"]')!.textContent).toContain(t('HOPITAL.ORIENTATION.VERROU', { nom: 'Dr Amadou Barry' }));
    expect(el.querySelector('#or-medecin')).toBeNull();
    (el.querySelector('[data-action="changer-medecin"]') as HTMLButtonElement).click();
    expect(ouvertures[0]).toMatchObject({ data: { mode: 'changer', idEpisode: 'ep-1', actuel: A } });
    expect(el.querySelector('[data-action="annuler-orientation"]')).not.toBeNull();
  });

  it('un autre agent voit le verrou, sans pouvoir le lever', () => {
    const { el } = monter(episode({ changer: false, annuler: false }));
    expect(el.querySelector('[data-role="pas-le-droit"]')).not.toBeNull();
    expect(el.querySelector('[data-action="changer-medecin"]')).toBeNull();
    expect(el.querySelector('[data-action="annuler-orientation"]')).toBeNull();
  });

  it('consultation commencee : la fiche le dit, et on n annule plus', () => {
    const { el } = monter(episode({ changer: false, annuler: false, consultationCommencee: true }));
    expect(el.querySelector('[data-role="commencee"]')!.textContent).toContain(t('HOPITAL.ORIENTATION.COMMENCEE'));
  });

  it('personne n attend le patient : le formulaire d orientation habituel', () => {
    const { el } = monter(episode({ orienter: true, changer: false, annuler: false }, { responsable: null, orientations: [] }));
    expect(el.querySelector('[data-role="verrou"]')).toBeNull();
    expect(el.querySelector('#or-medecin')).not.toBeNull();
    expect(el.querySelector('[data-role="orientations"]')).toBeNull();
  });

  it('le chemin : le plus recent d abord, avec le motif et l auteur', () => {
    const { el } = monter(episode());
    const etapes = [...el.querySelectorAll('[data-role="orientations"] li')];
    expect(etapes.map((e) => e.getAttribute('data-type'))).toEqual(['CHANGEE', 'ORIENTEE']);
    expect(etapes[0]!.textContent).toContain('Dr Fanta Sylla');
    expect(etapes[0]!.textContent).toContain('Dr Sylla absente');
    expect(etapes[0]!.textContent).toContain('Mariama Bah');
  });
});

describe('orientation : le medecin passe la main', () => {
  it('ouvre la fenetre en son nom, puis le patient quitte sa liste', () => {
    const ouvertures: unknown[] = [];
    const o: OrientationMedecinView = {
      idEpisode: 'ep-1', numeroEpisode: 'EP-2026-000001', statutEpisode: 'EN_COURS', motif: 'Fievre', service: 'Pediatrie',
      ouvertLe: '2026-12-05T08:00:00Z', orienteLe: '2026-12-05T08:10:00Z',
      patient: { id: 'p1', prenom: 'Awa', nom: 'Diallo', dateNaissance: '2019-01-01', sexe: 'F', telephone: '620000000' },
      structure: { id: 's', nom: 'Clinique Ymba' }, rendezVous: null,
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [OrientationsComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: MedecinService, useValue: { getOrientations: () => of({ success: true, data: [o] }) } },
        { provide: AuthService, useValue: { currentUser: signal({ id: 'med-a', prenom: 'Amadou', nom: 'Barry', role: 'MEDECIN' }) } },
        { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn(), info() {}, warning() {} } },
        { provide: MatDialog, useValue: { open: (_c: unknown, cfg: unknown) => { ouvertures.push(cfg); return { afterClosed: () => of(episode()) }; } } },
      ],
    });
    const fixture = TestBed.createComponent(OrientationsComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    (el.querySelector('[data-action="passer"]') as HTMLButtonElement).click();
    expect(ouvertures[0]).toMatchObject({ data: { mode: 'passer', idEpisode: 'ep-1', actuel: { id: 'med-a', prenom: 'Amadou', nom: 'Barry' } } });
    expect(fixture.componentInstance.orientations()).toEqual([]);
  });
});
