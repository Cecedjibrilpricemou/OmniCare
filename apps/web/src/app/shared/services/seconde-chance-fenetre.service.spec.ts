// Seconde chance (2026-12-31) : la fenetre de l'espace patient s'ouvre une
// seule fois, a la premiere visite apres l'absence.
//
// Ce que ce fichier tient :
//   - seule une seconde chance ouverte et jamais vue ouvre la fenetre ;
//   - a l'ouverture, elle est notee vue cote serveur (pas de retour sur un
//     autre appareil) ;
//   - « Choisir mes disponibilites » mene a Mes rendez-vous ; « Plus tard » non ;
//   - une seule verification par session, et rien sans seconde chance.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { DemandeRendezVousView, SecondeChanceView } from '@baobaoheath/shared-types';

import { SecondeChanceFenetreService, seanceAProposer } from './seconde-chance-fenetre.service';
import { PatientService } from '../../core/services/patient.service';
import { I18nService } from './i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const chance = (o: Partial<SecondeChanceView> = {}): SecondeChanceView => ({
  jusquA: '2026-12-27T10:16:00.000Z', ouverte: true, demandeeLe: null, creneaux: [],
  vueLe: null, utiliseeLe: null, expireeLe: null, ...o,
});

const demande = (id: string, secondeChance: SecondeChanceView | null): DemandeRendezVousView => ({
  id: `d-${id}`, statut: 'ACCEPTEE', seance: { idRendezVous: id, statut: 'ABSENT', secondeChance },
} as unknown as DemandeRendezVousView);

function monter(demandes: DemandeRendezVousView[], reponse: boolean) {
  const patient = {
    mesDemandesRendezVous: vi.fn(() => of({ success: true, data: demandes })),
    secondeChanceVue: vi.fn(() => of({ success: true, data: {} })),
  };
  const dialog = { open: vi.fn(() => ({ afterClosed: () => of(reponse) })) };
  const router = { navigate: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: PatientService, useValue: patient },
      { provide: MatDialog, useValue: dialog },
      { provide: Router, useValue: router },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  return { service: TestBed.inject(SecondeChanceFenetreService), patient, dialog, router };
}

describe('la seance a proposer', () => {
  it('seulement une seconde chance ouverte et jamais vue', () => {
    expect(seanceAProposer([demande('a', null)])).toBeNull();
    expect(seanceAProposer([demande('a', chance({ vueLe: '2026-12-21T00:00:00.000Z' }))])).toBeNull();
    expect(seanceAProposer([demande('a', chance({ ouverte: false }))])).toBeNull();
    expect(seanceAProposer([demande('a', null), demande('b', chance())])?.idRendezVous).toBe('b');
  });
});

describe('la fenetre de seconde chance', () => {
  it('s ouvre, est notee vue, et mene a Mes rendez-vous', () => {
    const { service, patient, dialog, router } = monter([demande('b', chance())], true);
    service.verifier();
    expect(patient.secondeChanceVue).toHaveBeenCalledWith('b');
    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(router.navigate).toHaveBeenCalledWith(['/patient/rendez-vous']);
  });

  it('« Plus tard » : notee vue quand meme, on reste ou on est', () => {
    const { service, patient, router } = monter([demande('b', chance())], false);
    service.verifier();
    expect(patient.secondeChanceVue).toHaveBeenCalledWith('b');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('une seule verification par session ; rien sans seconde chance', () => {
    const { service, patient, dialog } = monter([demande('a', null)], true);
    service.verifier();
    service.verifier();
    expect(patient.mesDemandesRendezVous).toHaveBeenCalledTimes(1);
    expect(dialog.open).not.toHaveBeenCalled();
    expect(patient.secondeChanceVue).not.toHaveBeenCalled();
  });
});
