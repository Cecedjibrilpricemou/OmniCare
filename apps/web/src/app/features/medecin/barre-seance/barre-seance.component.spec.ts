// Lot T4 (2026-12-12) : la barre de la séance en ligne, sur la fiche du médecin.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';
import type { SeanceDeLaFicheView } from '@baobaoheath/shared-types';

import { BarreSeanceComponent } from './barre-seance.component';
import { MedecinService } from '../../../core/services/medecin.service';
import { SocketService } from '../../../core/services/socket.service';
import { AppelService, AppelActif } from '../../../shared/services/appel.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const MAINTENANT = Date.now();
const SEANCE = (o: Partial<SeanceDeLaFicheView> = {}): SeanceDeLaFicheView => ({
  id: 'rdv-1', mode: 'EN_LIGNE', statut: 'PRESENT',
  prevuLe: new Date(MAINTENANT - 5 * 60_000).toISOString(), dureeMinutes: 20,
  seanceDebutLe: null, seanceFinLe: null, ...o,
});
const PATIENT = { prenom: 'Aissatou', nom: 'Bah', photoUrl: null };

function monter(seance: SeanceDeLaFicheView, options: { appeler?: boolean; appel?: Partial<AppelActif> | null } = {}) {
  const appel = signal<AppelActif | null>(options.appel ? ({ idAppel: 'a', idConversation: null, idRendezVous: 'rdv-1', sens: 'sortant', video: true, autre: PATIENT, etat: 'en_cours', ...options.appel } as AppelActif) : null);
  const appels = { appel, appelerSeance: vi.fn(async () => undefined), raccrocher: vi.fn() };
  const medecin = {
    terminerSeance: vi.fn(() => of({ success: true })),
    interrompreSeance: vi.fn(() => of({ success: true })),
  };
  const toastr = { success: vi.fn(), info: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [BarreSeanceComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: MedecinService, useValue: medecin },
      { provide: AppelService, useValue: appels },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: SocketService, useValue: { on: vi.fn(() => new Subject()), connecte: true } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(options.appeler ? { appeler: '1' } : {}) } } },
    ],
  });
  const fixture = TestBed.createComponent(BarreSeanceComponent);
  fixture.componentRef.setInput('seance', seance);
  fixture.componentRef.setInput('patient', PATIENT);
  const change = vi.fn();
  fixture.componentInstance.change.subscribe(change);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, appels, medecin, toastr, change };
}

const bouton = (el: HTMLElement, action: string) => el.querySelector(`[data-action="${action}"]`) as HTMLButtonElement | null;

describe('barre de la séance en ligne', () => {
  it('patient présent : appeler en vidéo ou en audio seul, mais pas encore terminer', async () => {
    const { el, appels } = monter(SEANCE());
    expect(el.textContent).toContain('TELE_SEANCE.RIEN_ENREGISTRE');
    expect(el.querySelector('[data-role="limite"]')).not.toBeNull();
    expect(bouton(el, 'terminer')).toBeNull();
    bouton(el, 'appeler-audio')!.click();
    expect(appels.appelerSeance).toHaveBeenCalledWith('rdv-1', PATIENT, false);
    bouton(el, 'appeler-video')!.click();
    expect(appels.appelerSeance).toHaveBeenCalledWith('rdv-1', PATIENT, true);
  });

  it('arrivé par « Commencer » : l’appel vidéo part tout de suite', () => {
    const { appels } = monter(SEANCE(), { appeler: true });
    expect(appels.appelerSeance).toHaveBeenCalledWith('rdv-1', PATIENT, true);
  });

  it('après la fin prévue + 10 min, plus d’appel possible', () => {
    const ancienne = SEANCE({ prevuLe: new Date(MAINTENANT - 60 * 60_000).toISOString() });
    const { el, appels, c } = monter(ancienne, { appeler: true });
    expect(c.peutAppeler()).toBe(false);
    expect(bouton(el, 'appeler-video')!.disabled).toBe(true);
    expect(appels.appelerSeance).not.toHaveBeenCalled();
  });

  it('appel de la séance en cours : pas de second appel', () => {
    const { el } = monter(SEANCE({ statut: 'EN_CONSULTATION', seanceDebutLe: new Date().toISOString() }), { appel: {} });
    expect(el.querySelector('[data-role="appel-en-cours"]')).not.toBeNull();
    expect(bouton(el, 'appeler-video')).toBeNull();
  });

  it('terminer demande une confirmation, puis raccroche et recharge la fiche', () => {
    const { el, fixture, medecin, appels, change } = monter(SEANCE({ statut: 'EN_CONSULTATION', seanceDebutLe: new Date().toISOString() }));
    bouton(el, 'terminer')!.click();
    expect(medecin.terminerSeance).not.toHaveBeenCalled();
    fixture.detectChanges();
    bouton(el, 'confirmer-terminer')!.click();
    expect(medecin.terminerSeance).toHaveBeenCalledWith('rdv-1');
    expect(appels.raccrocher).toHaveBeenCalled();
    expect(change).toHaveBeenCalled();
  });

  it('interrompre : la vidéo est nécessaire', () => {
    const { el, fixture, medecin, toastr } = monter(SEANCE({ statut: 'EN_CONSULTATION', seanceDebutLe: new Date().toISOString() }));
    bouton(el, 'interrompre-video')!.click();
    fixture.detectChanges();
    bouton(el, 'confirmer-interrompre')!.click();
    expect(medecin.interrompreSeance).toHaveBeenCalledWith('rdv-1', { raison: 'VIDEO_REQUISE' });
    expect(toastr.info).toHaveBeenCalledWith('TELE_SEANCE.OK_INTERROMPUE');
  });

  it('une erreur de l’API s’affiche', () => {
    const { c, medecin, toastr } = monter(SEANCE({ statut: 'EN_CONSULTATION' }));
    medecin.terminerSeance.mockReturnValueOnce(throwError(() => ({ status: 409, error: { error: 'Déjà terminée' } })));
    c.terminer();
    expect(toastr.error).toHaveBeenCalledWith('Déjà terminée', 'COMMON.ERROR_TITLE');
    expect(c.enCours()).toBe(false);
  });

  it('terminée : la durée, plus aucun bouton', () => {
    const debut = new Date(MAINTENANT - 30 * 60_000).toISOString();
    const fin = new Date(MAINTENANT - 12 * 60_000).toISOString();
    const { el, c } = monter(SEANCE({ statut: 'TERMINE', seanceDebutLe: debut, seanceFinLe: fin }));
    expect(c.dureeMinutes()).toBe(18);
    expect(el.querySelector('[data-role="terminee"]')).not.toBeNull();
    expect(el.querySelector('button')).toBeNull();
  });

  it('interrompue : le dit, plus aucun bouton', () => {
    const { el } = monter(SEANCE({ statut: 'INTERROMPU' }));
    expect(el.querySelector('[data-role="interrompue"]')).not.toBeNull();
    expect(el.querySelector('button')).toBeNull();
  });
});
