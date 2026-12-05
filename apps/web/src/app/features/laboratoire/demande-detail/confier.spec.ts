// Lot O1 (2026-12-05) : confier une demande a un laborantin.
//
// Ce que ce fichier tient :
//   - la fenetre propose les laborantins (sauf celui qui l'a deja), avec ce
//     qu'ils ont en cours ; changer de laborantin demande un motif ;
//   - la fiche dit a qui la demande est confiee, ou « personne » ;
//   - le responsable et l'accueil confient ; l'accueil ne preleve pas ;
//   - un laborantin prend une demande que personne n'a ; celle d'un autre,
//     il la voit sans pouvoir saisir ;
//   - la liste filtre « mes demandes » et « a confier ».
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { DemandeAnalyseView, LaborantinView } from '@baobaoheath/shared-types';

import { ConfierDialogComponent, ConfierDialogData } from './confier-dialog.component';
import { LaboDemandeDetailComponent } from './demande-detail.component';
import { LaboDemandesComponent } from '../demandes/demandes.component';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { AuthService } from '../../../core/services/auth.service';
import { OfflineQueueService } from '../../../core/services/offline-queue.service';
import { I18nService } from '../../../shared/services/i18n.service';

/** Le texte affiche pour une cle, dans la langue du test. */
const t = (cle: string, p?: Record<string, string>) => TestBed.inject(I18nService).t(cle, p);

const LABORANTINS: LaborantinView[] = [
  { id: 'tech-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, enCours: 3 },
  { id: 'tech-moussa', prenom: 'Moussa', nom: 'Sylla', photoUrl: null, enCours: 0 },
];

const MOUSSA = { id: 'tech-moussa', prenom: 'Moussa', nom: 'Sylla', role: 'TECHNICIEN_LABO' };

function demande(extra: Partial<DemandeAnalyseView> = {}): DemandeAnalyseView {
  return {
    id: 'da-1', numero: 'DA-2026-000042', urgence: 'URGENT', statut: 'RECUE', indicationClinique: null, consignesPatient: null,
    creeLe: '2026-12-05T08:00:00Z', transmiseLe: '2026-12-05T08:00:00Z', annuleeLe: null, motifAnnulation: null,
    idEpisode: 'ep-1', numeroEpisode: 'EP-1', patient: { id: 'p1', prenom: 'Fanta', nom: 'Camara' },
    prescripteur: { id: 'm1', prenom: 'Ibrahima', nom: 'Sow', role: 'MEDECIN' },
    laboratoire: { id: 'labo-A', nom: 'Labo Kindia', type: 'LABORATOIRE', prefecture: 'Kindia' },
    lignes: [], lieuPrelevement: null, creneauPrelevement: null, recueLe: null, preleveeLe: null, valideeLe: null, valideur: null,
    commentaireLaboratoire: null, commentaireMedecin: null, libereePar: null, diffuseePatientLe: null,
    echantillons: [], alerteCritiqueEnAttente: false, laborantin: null, confieeLe: null, attributions: [],
    ...extra,
  } as unknown as DemandeAnalyseView;
}

describe('confier : la fenetre', () => {
  function monter(data: ConfierDialogData, erreur = false) {
    const appels = { confier: [] as unknown[], fermetures: [] as unknown[] };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [ConfierDialogComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: (v?: unknown) => appels.fermetures.push(v) } },
        {
          provide: LaboratoireService,
          useValue: {
            laborantins: () => of({ success: true, data: LABORANTINS }),
            confier: (id: string, dto: unknown) => {
              appels.confier.push({ id, dto });
              return erreur ? throwError(() => ({ error: { error: 'La demande vient d etre modifiee' } })) : of({ success: true, data: demande({ laborantin: MOUSSA as never }) });
            },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ConfierDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { c: fixture.componentInstance, el, appels, rendre: () => { fixture.detectChanges(); return el; } };
  }

  it('chaque laborantin, avec ce qu il a en cours ; choisir puis confier, sans motif la premiere fois', () => {
    const { c, el, appels, rendre } = monter({ idDemande: 'da-1', numero: 'DA-1', actuel: null });
    expect([...el.querySelectorAll('[data-laborantin]')].map((b) => b.getAttribute('data-laborantin'))).toEqual(['tech-awa', 'tech-moussa']);
    expect(el.textContent).toContain('3');
    expect(c.pret()).toBe(false);
    (el.querySelector('[data-laborantin="tech-moussa"]') as HTMLButtonElement).click();
    rendre();
    expect(c.pret()).toBe(true);
    (el.querySelector('[data-action="confirmer"]') as HTMLButtonElement).click();
    expect(appels.confier).toEqual([{ id: 'da-1', dto: { idLaborantin: 'tech-moussa' } }]);
    expect((appels.fermetures[0] as DemandeAnalyseView).laborantin?.id).toBe('tech-moussa');
  });

  it('changer de laborantin : celui qui l a n est pas propose, et le motif est exige', () => {
    const { c, el, appels } = monter({ idDemande: 'da-1', numero: 'DA-1', actuel: { id: 'tech-awa', prenom: 'Awa', nom: 'Bah' } });
    expect([...el.querySelectorAll('[data-laborantin]')].map((b) => b.getAttribute('data-laborantin'))).toEqual(['tech-moussa']);
    c.choisi.set('tech-moussa');
    c.motif.set('  ');
    expect(c.pret()).toBe(false);
    c.motif.set('Awa est absente');
    expect(c.pret()).toBe(true);
    c.confier();
    expect(appels.confier).toEqual([{ id: 'da-1', dto: { idLaborantin: 'tech-moussa', motif: 'Awa est absente' } }]);
  });

  it('une erreur s affiche, la fenetre reste ouverte', () => {
    const { c, appels, rendre } = monter({ idDemande: 'da-1', numero: 'DA-1', actuel: null }, true);
    c.choisi.set('tech-awa');
    c.confier();
    expect(rendre().querySelector('[role="alert"]')!.textContent).toContain('modifiee');
    expect(appels.fermetures).toEqual([]);
  });
});

describe('confier : la fiche de la demande', () => {
  function monter(role: string, idMoi: string, d: DemandeAnalyseView) {
    const appels = { prendre: [] as string[] };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [LaboDemandeDetailComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'da-1' } } } },
        {
          provide: LaboratoireService,
          useValue: {
            getDemande: () => of({ success: true, data: d }),
            prendre: (id: string) => { appels.prendre.push(id); return of({ success: true, data: { ...d, laborantin: { id: idMoi, prenom: 'Moi', nom: 'X', role } } }); },
          },
        },
        { provide: AuthService, useValue: { currentUser: signal({ id: idMoi, role }) } },
        { provide: OfflineQueueService, useValue: { enAttente: signal([]) } },
        { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn(), info() {}, warning() {} } },
      ],
    });
    const fixture = TestBed.createComponent(LaboDemandeDetailComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { c: fixture.componentInstance, el, appels, rendre: () => { fixture.detectChanges(); return el; } };
  }
  const texte = (el: HTMLElement, sel: string) => el.querySelector(sel)?.textContent?.trim() ?? null;

  it('l accueil voit « personne », confie, et ne preleve pas', () => {
    const { el } = monter('AGENT_ACCUEIL', 'acc-1', demande());
    expect(texte(el, '[data-role="laborantin-nom"]')).toBe(t('LABO.CONFIER.PERSONNE'));
    expect(el.querySelector('[data-action="confier"]')).not.toBeNull();
    expect(el.querySelector('[data-action="prendre"]')).toBeNull();
    expect(el.textContent).not.toContain(t('LABO.DETAIL.ACTION_PRELEVER'));
    expect(el.textContent).not.toContain(t('LABO.REDIRECTION.BOUTON'));
  });

  it('le responsable change de laborantin ; le chemin est affiche', () => {
    const { el } = monter('ADMIN_STRUCTURE', 'admin-1', demande({
      laborantin: MOUSSA as never,
      attributions: [{ le: '2026-12-05T09:00:00Z', laborantin: MOUSSA as never, precedent: null, par: { id: 'acc-1', prenom: 'Fatou', nom: 'Diallo', role: 'AGENT_ACCUEIL' } as never, motif: null }],
    }));
    expect(texte(el, '[data-role="laborantin-nom"]')).toBe('Moussa Sylla');
    expect(texte(el, '[data-action="confier"]')).toContain(t('LABO.CONFIER.BOUTON_CHANGER'));
    expect(el.querySelector('[data-role="attributions"]')!.textContent).toContain('Fatou Diallo');
    expect(el.textContent).toContain(t('LABO.DETAIL.ACTION_PRELEVER'));
  });

  it('un laborantin prend une demande que personne n a', () => {
    const { el, appels, rendre } = monter('TECHNICIEN_LABO', 'tech-awa', demande());
    (el.querySelector('[data-action="prendre"]') as HTMLButtonElement).click();
    expect(appels.prendre).toEqual(['da-1']);
    expect(texte(rendre(), '[data-role="laborantin-nom"]')).toBe('Moi X');
    expect(el.querySelector('[data-action="prendre"]')).toBeNull();
  });

  it('celle d un autre : il la voit, ne la prend pas, ne saisit pas', () => {
    const { c, el } = monter('TECHNICIEN_LABO', 'tech-awa', demande({ statut: 'PRELEVEE', laborantin: MOUSSA as never }));
    expect(el.querySelector('[data-role="confiee-autre"]')).not.toBeNull();
    expect(el.querySelector('[data-action="prendre"]')).toBeNull();
    expect(el.querySelector('[data-action="confier"]')).toBeNull();
    expect(c.peutSaisir()).toBe(false);
  });

  it('la sienne : il saisit', () => {
    const { c } = monter('TECHNICIEN_LABO', 'tech-moussa', demande({ statut: 'PRELEVEE', laborantin: MOUSSA as never }));
    expect(c.peutSaisir()).toBe(true);
  });
});

describe('confier : la liste des demandes', () => {
  function monter(role: string) {
    const appels: Record<string, unknown>[] = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [LaboDemandesComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: LaboratoireService,
          useValue: {
            fileDesDemandes: (p: Record<string, unknown>) => {
              appels.push(p);
              return of({ success: true, data: { items: [demande(), demande({ id: 'da-2', laborantin: MOUSSA as never })], total: 2, page: 1, limit: 20 } });
            },
          },
        },
        { provide: AuthService, useValue: { currentUser: signal({ id: 'u-1', role }) } },
        { provide: ToastrService, useValue: { success() {}, error() {}, info() {}, warning() {} } },
      ],
    });
    const fixture = TestBed.createComponent(LaboDemandesComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { el, appels, rendre: () => { fixture.detectChanges(); return el; } };
  }

  it('le laborantin filtre « mes demandes » ; chaque demande dit qui l a, ou qu elle est a confier', () => {
    const { el, appels } = monter('TECHNICIEN_LABO');
    expect([...el.querySelectorAll('[data-confiee]')].map((b) => b.getAttribute('data-confiee'))).toEqual(['MOI', 'PERSONNE']);
    expect(el.querySelectorAll('[data-role="a-confier"]').length).toBe(1);
    expect(el.querySelector('[data-role="laborantin"]')!.textContent).toContain(t('LABO.CONFIER.CONFIEE_A', { nom: 'Moussa Sylla' }));
    (el.querySelector('[data-confiee="MOI"]') as HTMLButtonElement).click();
    expect(appels.at(-1)).toMatchObject({ confiee: 'MOI' });
  });

  it('l accueil n a que « a confier »', () => {
    const { el } = monter('AGENT_ACCUEIL');
    expect([...el.querySelectorAll('[data-confiee]')].map((b) => b.getAttribute('data-confiee'))).toEqual(['PERSONNE']);
  });
});
