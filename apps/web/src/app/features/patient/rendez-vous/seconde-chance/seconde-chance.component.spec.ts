// Seconde chance (2026-12-31) : le patient absent a une seance payee donne
// ses disponibilites.
//
// Ce que ce fichier tient :
//   - ouverte : 1 a 3 creneaux, un jour (aujourd'hui a +30 jours) et un moment ;
//   - deux creneaux identiques ou un jour manquant : on n'envoie pas ;
//   - l'envoi part a l'API puis previent la page ;
//   - envoyee : les creneaux s'affichent, plus de formulaire ;
//   - expiree : le delai est passe ;
//   - chaque texte existe en francais et en anglais.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';
import type { SeanceTeleconsultationView, SecondeChanceView } from '@baobaoheath/shared-types';

import { SecondeChanceComponent, creneauxPrets } from './seconde-chance.component';
import { PatientService } from '../../../../core/services/patient.service';
import { I18nService } from '../../../../shared/services/i18n.service';
import fr from '../../../../shared/i18n/fr.json';
import en from '../../../../shared/i18n/en.json';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const MAINTENANT = Date.parse('2026-12-21T09:00:00Z');

const chance = (o: Partial<SecondeChanceView> = {}): SecondeChanceView => ({
  jusquA: '2026-12-27T10:16:00.000Z', ouverte: true, demandeeLe: null, creneaux: [],
  vueLe: null, utiliseeLe: null, expireeLe: null, ...o,
});

const seance = (secondeChance: SecondeChanceView | null): SeanceTeleconsultationView => ({
  idRendezVous: 'rdv-1', statut: 'ABSENT', secondeChance,
} as unknown as SeanceTeleconsultationView);

function monter(s: SeanceTeleconsultationView) {
  const patient = { envoyerSecondeChance: vi.fn(() => of({ success: true, data: s })) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [SecondeChanceComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PatientService, useValue: patient },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(SecondeChanceComponent);
  fixture.componentRef.setInput('seance', s);
  fixture.componentRef.setInput('maintenant', MAINTENANT);
  const envoye = vi.fn();
  fixture.componentInstance.envoye.subscribe(envoye);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = async () => { await fixture.whenStable(); fixture.detectChanges(); };
  return { fixture, el, patient, envoye, rendre };
}

const saisir = (input: HTMLInputElement, valeur: string) => {
  input.value = valeur;
  input.dispatchEvent(new Event('input'));
};

describe('les creneaux prets a envoyer', () => {
  const min = '2026-12-21';
  const max = '2027-01-20';
  it('un jour dans la periode et un moment, sans doublon', () => {
    expect(creneauxPrets([{ date: '2026-12-23', moment: 'MATIN' }], min, max)).toBe(true);
    expect(creneauxPrets([{ date: '2026-12-21', moment: 'SOIR' }], min, max)).toBe(true);
    expect(creneauxPrets([], min, max)).toBe(false);
    expect(creneauxPrets([{ date: '', moment: 'MATIN' }], min, max)).toBe(false);
    expect(creneauxPrets([{ date: '2026-12-20', moment: 'MATIN' }], min, max)).toBe(false);
    expect(creneauxPrets([{ date: '2027-01-21', moment: 'MATIN' }], min, max)).toBe(false);
    expect(creneauxPrets([{ date: '2026-12-23', moment: 'MATIN' }, { date: '2026-12-23', moment: 'MATIN' }], min, max)).toBe(false);
    expect(creneauxPrets([{ date: '2026-12-23', moment: 'MATIN' }, { date: '2026-12-23', moment: 'SOIR' }], min, max)).toBe(true);
  });
});

describe('la seconde chance du patient', () => {
  it('ouverte : un creneau au depart, des jours d aujourd hui a +30 jours', () => {
    const { el } = monter(seance(chance()));
    const jours = el.querySelectorAll<HTMLInputElement>('[data-role="creneau"] input[type="date"]');
    expect(jours.length).toBe(1);
    expect(jours[0]!.min).toBe('2026-12-21');
    expect(jours[0]!.max).toBe('2027-01-20');
    expect(el.querySelector('[data-role="limite"]')).not.toBeNull();
    expect(el.querySelector<HTMLButtonElement>('[data-action="envoyer"]')!.disabled).toBe(true);
  });

  it('jusqu a 3 creneaux, et on peut en retirer', async () => {
    const { el, rendre } = monter(seance(chance()));
    const ajouter = () => el.querySelector<HTMLButtonElement>('[data-action="ajouter"]');
    ajouter()!.click(); await rendre();
    ajouter()!.click(); await rendre();
    expect(el.querySelectorAll('[data-role="creneau"]').length).toBe(3);
    expect(ajouter()).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-role="creneau"] [data-action="retirer"]')!.click(); await rendre();
    expect(el.querySelectorAll('[data-role="creneau"]').length).toBe(2);
  });

  it('envoie les creneaux choisis, puis previent la page', async () => {
    const { el, patient, envoye, rendre } = monter(seance(chance()));
    el.querySelector<HTMLButtonElement>('[data-action="ajouter"]')!.click(); await rendre();
    const lignes = el.querySelectorAll<HTMLElement>('[data-role="creneau"]');
    saisir(lignes[0]!.querySelector('input[type="date"]')!, '2026-12-23'); await rendre();
    saisir(lignes[1]!.querySelector('input[type="date"]')!, '2026-12-24'); await rendre();
    lignes[1]!.querySelector<HTMLButtonElement>('[data-moment="SOIR"]')!.click(); await rendre();
    const bouton = el.querySelector<HTMLButtonElement>('[data-action="envoyer"]')!;
    expect(bouton.disabled).toBe(false);
    bouton.click(); await rendre();
    expect(patient.envoyerSecondeChance).toHaveBeenCalledWith('rdv-1', {
      creneaux: [{ date: '2026-12-23', moment: 'MATIN' }, { date: '2026-12-24', moment: 'SOIR' }],
    });
    expect(envoye).toHaveBeenCalled();
  });

  it('deux creneaux identiques : le patient le voit et n envoie pas', async () => {
    const { el, rendre } = monter(seance(chance()));
    el.querySelector<HTMLButtonElement>('[data-action="ajouter"]')!.click(); await rendre();
    for (const ligne of el.querySelectorAll<HTMLElement>('[data-role="creneau"]')) {
      saisir(ligne.querySelector('input[type="date"]')!, '2026-12-23'); await rendre();
    }
    expect(el.querySelector('[data-role="doublon"]')).not.toBeNull();
    expect(el.querySelector<HTMLButtonElement>('[data-action="envoyer"]')!.disabled).toBe(true);
  });

  it('envoyee : les creneaux, plus de formulaire', () => {
    const { el } = monter(seance(chance({
      ouverte: false, demandeeLe: '2026-12-21T10:00:00.000Z',
      creneaux: [{ date: '2026-12-23', moment: 'MATIN' }, { date: '2026-12-24', moment: 'SOIR' }],
    })));
    expect(el.querySelector('[data-role="envoyees"]')).not.toBeNull();
    expect(el.querySelectorAll('[data-role="creneau-envoye"]').length).toBe(2);
    expect(el.querySelector('[data-action="envoyer"]')).toBeNull();
  });

  it('expiree : le delai est passe', () => {
    const { el } = monter(seance(chance({ ouverte: false, expireeLe: '2026-12-27T11:00:00.000Z' })));
    expect(el.querySelector('[data-role="expiree"]')).not.toBeNull();
    expect(el.querySelector('[data-action="envoyer"]')).toBeNull();
  });
});

describe('les textes de la seconde chance', () => {
  const CLES = [
    'TITRE', 'AIDE', 'JOUR', 'MOMENT', 'MATIN', 'APRES_MIDI', 'SOIR', 'AJOUTER', 'RETIRER', 'ENVOYER', 'DOUBLON',
    'OK', 'ERR', 'ENVOYEES', 'EXPIREE', 'UTILISEE', 'REGLE', 'FENETRE_TITRE', 'FENETRE_TEXTE', 'FENETRE_CHOISIR', 'FENETRE_PLUS_TARD',
  ];
  it.each(CLES)('PATIENT.RDV.SECONDE.%s existe en francais et en anglais', (cle) => {
    const lire = (d: unknown) => (d as { PATIENT: { RDV: { SECONDE: Record<string, string> } } }).PATIENT.RDV.SECONDE[cle];
    expect(lire(fr)).toBeTruthy();
    expect(lire(en)).toBeTruthy();
  });
});
