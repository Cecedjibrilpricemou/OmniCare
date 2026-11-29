// « Accès à mon dossier » : le patient répond aux médecins.
//
// Ce que ce fichier tient :
//   - les demandes en attente viennent en tête, avec Accepter et Refuser ;
//   - un accord se retire après confirmation, jamais d'un seul clic ;
//   - après un refus ou un retrait, on peut encore accorder ;
//   - un accord expiré ne propose plus rien ;
//   - la réponse remplace la ligne sans recharger la page ;
//   - (EF-02-05) les 5 parties sont cochées par défaut ; le patient décoche ce
//     qu'il garde ; rien de coché, on ne peut pas accorder ; un accord donné
//     se modifie sans être retiré.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { AutorisationAccesDossierView, PartieDossier, StatutAutorisationAcces } from '@baobaoheath/shared-types';

const TOUT: PartieDossier[] = ['FICHE', 'CONSULTATIONS', 'TRAITEMENTS', 'RESULTATS', 'VACCINATIONS'];

import { AccesDossierComponent } from './acces-dossier.component';
import { PatientService } from '../../../core/services/patient.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, p?: Record<string, unknown>): string {
    return p ? `${cle} ${JSON.stringify(p)}` : cle;
  }
}

function aut(id: string, statut: StatutAutorisationAcces, parties: PartieDossier[] = TOUT): AutorisationAccesDossierView {
  return {
    id, statut, parties, medecin: `Dr ${id}`, structure: 'Hôpital Donka', rendezVousLe: '2026-11-22T09:00:00Z',
    demandeeLe: '2026-11-18T08:00:00Z', decideeLe: null, retireeLe: null, expireLe: null,
  };
}

function monter(liste: AutorisationAccesDossierView[], confirme = true) {
  const repondreAccesDossier = vi.fn((id: string, geste: string, parties?: PartieDossier[]) => {
    const statut = ({ accorder: 'ACCORDEE', refuser: 'REFUSEE', retirer: 'RETIREE' } as const)[geste as 'accorder'];
    const ligne = liste.find((a) => a.id === id)!;
    return of({ success: true, data: { ...ligne, statut, parties: parties ?? ligne.parties } });
  });
  const modifierPartiesAcces = vi.fn((id: string, parties: PartieDossier[]) =>
    of({ success: true, data: { ...liste.find((a) => a.id === id)!, parties } }));
  const open = vi.fn(() => ({ afterClosed: () => of(confirme) }));

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AccesDossierComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PatientService, useValue: { mesAccesDossier: () => of({ success: true, data: liste }), repondreAccesDossier, modifierPartiesAcces } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: { error: vi.fn(), success: vi.fn() } },
    ],
  });
  // MatDialogModule fournit son propre MatDialog : on le remplace la ou il est.
  TestBed.overrideProvider(MatDialog, { useValue: { open } });
  const fixture = TestBed.createComponent(AccesDossierComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, repondreAccesDossier, modifierPartiesAcces, open, c: fixture.componentInstance };
}

const cartes = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('.bb-acces__carte'));
const boutons = (carte: HTMLElement) => Array.from(carte.querySelectorAll<HTMLButtonElement>('button'));
const libelles = (carte: HTMLElement) => boutons(carte).map((b) => b.textContent?.trim());

describe('acces a mon dossier', () => {
  it('rien encore : le dit, sans carte', () => {
    const { el } = monter([]);
    expect(cartes(el)).toHaveLength(0);
    expect(el.querySelector('.bb-acces__vide')).not.toBeNull();
  });

  it('les demandes en attente en tete, avec accepter et refuser', () => {
    const { el } = monter([aut('a', 'DEMANDEE'), aut('b', 'ACCORDEE')]);
    const [premiere] = cartes(el);
    expect(premiere!.classList).toContain('bb-acces__carte--attente');
    expect(libelles(premiere!)).toEqual(['PATIENT.ACCES_DOSSIER.ACCORDER', 'PATIENT.ACCES_DOSSIER.REFUSER']);
  });

  it('accepter : la reponse remplace la ligne', () => {
    const { el, fixture, repondreAccesDossier } = monter([aut('a', 'DEMANDEE')]);
    boutons(cartes(el)[0]!)[0]!.click();
    fixture.detectChanges();
    expect(repondreAccesDossier).toHaveBeenCalledWith('a', 'accorder', TOUT);
    const [carte] = cartes(el);
    expect(carte!.querySelector('.bb-acces__statut')?.getAttribute('data-statut')).toBe('ACCORDEE');
    expect(libelles(carte!)).toEqual(['PATIENT.ACCES_DOSSIER.MODIFIER_PARTIES', 'PATIENT.ACCES_DOSSIER.RETIRER']);
  });

  it('refuser', () => {
    const { el, repondreAccesDossier } = monter([aut('a', 'DEMANDEE')]);
    boutons(cartes(el)[0]!)[1]!.click();
    expect(repondreAccesDossier).toHaveBeenCalledWith('a', 'refuser', undefined);
  });

  it('retirer demande confirmation', () => {
    const annule = monter([aut('a', 'ACCORDEE')], false);
    boutons(cartes(annule.el)[0]!)[1]!.click();
    expect(annule.open).toHaveBeenCalledTimes(1);
    expect(annule.repondreAccesDossier).not.toHaveBeenCalled();

    const confirme = monter([aut('a', 'ACCORDEE')], true);
    boutons(cartes(confirme.el)[0]!)[1]!.click();
    expect(confirme.repondreAccesDossier).toHaveBeenCalledWith('a', 'retirer', undefined);
  });

  it('apres un refus ou un retrait, on peut encore accorder ; expire, plus rien', () => {
    const { el } = monter([aut('r', 'REFUSEE'), aut('t', 'RETIREE'), aut('x', 'EXPIREE')]);
    const [refus, retrait, expire] = cartes(el);
    expect(libelles(refus!)).toEqual(['PATIENT.ACCES_DOSSIER.REACCORDER']);
    expect(libelles(retrait!)).toEqual(['PATIENT.ACCES_DOSSIER.REACCORDER']);
    expect(boutons(expire!)).toHaveLength(0);
  });
});

describe('ce que je partage, partie par partie (EF-02-05)', () => {
  const cases = (carte: HTMLElement) => Array.from(carte.querySelectorAll<HTMLInputElement>('.bb-acces__partie input'));

  it('une demande : les 5 parties, toutes cochees', () => {
    const { el } = monter([aut('a', 'DEMANDEE')]);
    const c = cases(cartes(el)[0]!);
    expect(c).toHaveLength(5);
    expect(c.every((x) => x.checked)).toBe(true);
  });

  it('decocher : seul le reste est partage, dans l ordre de l ecran', () => {
    const { el, fixture, repondreAccesDossier } = monter([aut('a', 'DEMANDEE')]);
    cases(cartes(el)[0]!)[0]!.click(); // fiche
    cases(cartes(el)[0]!)[3]!.click(); // resultats
    fixture.detectChanges();
    boutons(cartes(el)[0]!)[0]!.click();
    expect(repondreAccesDossier).toHaveBeenCalledWith('a', 'accorder', ['CONSULTATIONS', 'TRAITEMENTS', 'VACCINATIONS']);
  });

  it('rien de coche : on ne peut pas accorder, et c est dit', () => {
    const { el, fixture, repondreAccesDossier } = monter([aut('a', 'DEMANDEE')]);
    for (const x of cases(cartes(el)[0]!)) x.click();
    fixture.detectChanges();
    const [accorder] = boutons(cartes(el)[0]!);
    expect(accorder!.disabled).toBe(true);
    expect(el.querySelector('.bb-acces__aucune')).not.toBeNull();
    accorder!.click();
    expect(repondreAccesDossier).not.toHaveBeenCalled();
  });

  it('un accord donne dit ce qui est partage, et se modifie sans etre retire', () => {
    const { el, fixture, modifierPartiesAcces, repondreAccesDossier } = monter([aut('a', 'ACCORDEE', ['FICHE', 'RESULTATS'])]);
    expect(el.querySelector('.bb-acces__partage')!.textContent).toContain('PATIENT.ACCES_DOSSIER.PARTAGE');
    boutons(cartes(el)[0]!)[0]!.click(); // modifier
    fixture.detectChanges();
    const c = cases(cartes(el)[0]!);
    expect(c.map((x) => x.checked)).toEqual([true, false, false, true, false]);
    c[4]!.click(); // + vaccinations
    fixture.detectChanges();
    boutons(cartes(el)[0]!)[0]!.click(); // enregistrer
    expect(modifierPartiesAcces).toHaveBeenCalledWith('a', ['FICHE', 'RESULTATS', 'VACCINATIONS']);
    expect(repondreAccesDossier).not.toHaveBeenCalled();
  });

  it('chaque cle existe en francais et en anglais', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const fr = lire('fr'), en = lire('en');
    expect(Object.keys(en.PATIENT.ACCES_DOSSIER).sort()).toEqual(Object.keys(fr.PATIENT.ACCES_DOSSIER).sort());
    for (const p of TOUT) {
      expect(typeof fr.PATIENT.ACCES_DOSSIER[`PARTIE_${p}`]).toBe('string');
      expect(typeof fr.PATIENT.ACCES_DOSSIER[`PARTIE_${p}_AIDE`]).toBe('string');
    }
    for (const k of ['NON_PARTAGE', 'PARTAGE_PARTIEL', 'TRAITEMENTS_SEULS', 'SANS_TRAITEMENTS']) {
      expect(typeof fr.MEDECIN.DOSSIER.HISTORIQUE[k], k).toBe('string');
      expect(typeof en.MEDECIN.DOSSIER.HISTORIQUE[k], k).toBe('string');
    }
  });
});
