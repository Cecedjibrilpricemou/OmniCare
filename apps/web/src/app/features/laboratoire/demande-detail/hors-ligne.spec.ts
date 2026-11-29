// La saisie des resultats au laboratoire pendant une coupure (EF-04-11,
// 2026-11-28).
//
// Ce que ce fichier tient :
//   - la saisie passe par la file hors ligne, avec la demande et les valeurs ;
//   - en ligne, la fiche se met a jour comme avant ;
//   - hors ligne, les valeurs restent a l'ecran et la fiche dit que la saisie
//     attend le reseau ;
//   - chaque texte existe en francais et en anglais.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { Observable, map, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { DemandeAnalyseView } from '@baobaoheath/shared-types';

import { LaboDemandeDetailComponent } from './demande-detail.component';
import { LaboratoireService } from '../../../core/services/laboratoire.service';
import { AuthService } from '../../../core/services/auth.service';
import { EnqueueInput, MutationEnAttente, OfflineQueueService } from '../../../core/services/offline-queue.service';

const DEMANDE = {
  id: 'da-1', numero: 'DA-2026-000042', urgence: 'ROUTINE', statut: 'PRELEVEE', indicationClinique: null, consignesPatient: null,
  creeLe: '2026-11-28T08:00:00Z', transmiseLe: '2026-11-28T08:00:00Z', annuleeLe: null, motifAnnulation: null,
  idEpisode: 'ep-1', numeroEpisode: 'EP-1', patient: { id: 'p1', prenom: 'Awa', nom: 'Diallo' },
  prescripteur: { id: 'm1', prenom: 'F', nom: 'Camara', role: 'MEDECIN' },
  laboratoire: { id: 'labo-A', nom: 'Labo Kindia', type: 'LABORATOIRE', prefecture: 'Kindia' },
  lignes: [{ id: 'li-hb', commentaire: null, resultat: null, examen: { id: 'ex-hb', codeLoinc: '718-7', libelle: 'Hémoglobine', categorie: 'HEMATOLOGIE', specimen: 'SANG' } }],
  lieuPrelevement: null, creneauPrelevement: null, recueLe: null, preleveeLe: '2026-11-28T09:00:00Z', valideeLe: null, valideur: null,
  commentaireLaboratoire: null, commentaireMedecin: null, libereePar: null, diffuseePatientLe: null,
  echantillons: [{ id: 'ec-1', code: 'EC-2026-000001', specimen: 'SANG', preleveLe: '2026-11-28T09:00:00Z', commentaire: null, preleveur: { id: 'tech-1', prenom: 'M', nom: 'Bah', role: 'TECHNICIEN_LABO' } }],
  alerteCritiqueEnAttente: false,
} as unknown as DemandeAnalyseView;

/** Une file hors ligne factice : on choisit si le reseau repond. */
class FileFactice {
  enLigne = true;
  files: EnqueueInput[] = [];
  readonly enAttente = signal<MutationEnAttente[]>([]);
  executeOrQueue<T>(requete$: Observable<T>, repli: EnqueueInput) {
    if (this.enLigne) return requete$.pipe(map((data) => ({ synchronise: true, data })));
    this.files.push(repli);
    this.enAttente.set([{ ...repli, clientMutationId: 'cm-1', queuedAt: '', statut: 'pending' } as MutationEnAttente]);
    return of({ synchronise: false });
  }
}

function monter(file: FileFactice) {
  const appelsEnLigne: unknown[] = [];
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
          getDemande: () => of({ success: true, data: DEMANDE }),
          saisirResultats: (id: string, dto: unknown) => {
            appelsEnLigne.push({ id, dto });
            return of({ success: true, data: { ...DEMANDE, statut: 'EN_ANALYSE' } });
          },
        },
      },
      { provide: AuthService, useValue: { currentUser: signal({ id: 'tech-1', role: 'TECHNICIEN_LABO' }) } },
      { provide: OfflineQueueService, useValue: file },
      { provide: ToastrService, useValue: { success() {}, error() {}, info() {}, warning() {} } },
    ],
  });
  const fixture = TestBed.createComponent(LaboDemandeDetailComponent);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  c.saisies.update((s) => ({ ...s, 'li-hb': { ...s['li-hb'], valeur: '6.2' } }));
  return { c, appelsEnLigne, rendre: () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; } };
}

describe('saisie des resultats : avec et sans reseau', () => {
  it('en ligne : la saisie part et la fiche se met a jour', () => {
    const file = new FileFactice();
    const { c, appelsEnLigne } = monter(file);
    c.enregistrerResultats();
    expect(appelsEnLigne).toHaveLength(1);
    expect(c.demande()?.statut).toBe('EN_ANALYSE');
    expect(file.files).toEqual([]);
  });

  it('sans reseau : la saisie entre dans la file, avec la demande et les valeurs', () => {
    const file = new FileFactice();
    file.enLigne = false;
    const { c } = monter(file);
    c.enregistrerResultats();
    expect(file.files).toHaveLength(1);
    expect(file.files[0]).toEqual(expect.objectContaining({
      entityType: 'ResultatAnalyse', operation: 'UPDATE', entityId: 'da-1',
      payload: { resultats: [expect.objectContaining({ idLigne: 'li-hb', valeur: '6.2' })] },
    }));
    // Les valeurs restent a l'ecran, la fiche n'a pas change.
    expect(c.saisies()['li-hb'].valeur).toBe('6.2');
    expect(c.demande()?.statut).toBe('PRELEVEE');
  });

  it('la fiche dit qu une saisie attend le reseau', () => {
    const file = new FileFactice();
    file.enLigne = false;
    const { c, rendre } = monter(file);
    expect(c.saisieEnAttente()).toBe(false);
    c.enregistrerResultats();
    expect(c.saisieEnAttente()).toBe(true);
    expect(rendre().querySelector('.bb-banner .pi-cloud-upload')).not.toBeNull();
  });
});

describe('saisie hors ligne : les textes', () => {
  it('chaque cle existe en francais et en anglais', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    expect(Object.keys(en.LABO.HORS_LIGNE).sort()).toEqual(Object.keys(fr.LABO.HORS_LIGNE).sort());
    const sources = [
      join('features', 'laboratoire', 'demande-detail', 'demande-detail.component.ts'),
      join('features', 'laboratoire', 'demande-detail', 'demande-detail.component.html'),
      join('shared', 'components', 'labo-layout', 'labo-layout.component.html'),
    ].map((f) => readFileSync(join(process.cwd(), 'src', 'app', f), 'utf8')).join(' ');
    for (const cle of new Set(sources.match(/LABO\.HORS_LIGNE\.[A-Z_]+/g))) {
      expect(typeof fr.LABO.HORS_LIGNE[cle.split('.')[2]], cle).toBe('string');
    }
  });
});
