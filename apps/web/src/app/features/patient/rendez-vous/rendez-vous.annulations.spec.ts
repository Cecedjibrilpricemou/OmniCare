// Lot T6 (2026-12-12) : absences, retards et annulations, vus du patient.
//
// Ce que ce fichier tient :
//   - la règle de la clinique (délai, pourcentage) est montrée avant de payer ;
//   - le patient annule jusqu'à l'heure, en voyant ce qui lui sera rendu ;
//   - avant le délai, il demande une autre heure (une fois) ; il ne déplace pas ;
//   - après une annulation de la clinique, il choisit : remboursement ou nouvelle heure ;
//     sans choix en 7 jours, le remboursement entier est automatique (la date est dite) ;
//   - absent, annulée : plus de bouton de paiement ; l'état de chaque remboursement ;
//   - un paiement arrivé trop tard : un message, rendu en entier ;
//   - le médecin en retard : un message dans la salle, la règle du T4 tient.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { DemandeRendezVousView, SeanceTeleconsultationView, TeleconsultationInfoView } from '@baobaoheath/shared-types';

import {
  RendezVousComponent, aUnPaiementTardif, dansLeDelai, doitChoisir, etatSalle, limiteDuChoix, medecinEnRetard, peutAnnulerSeance, peutDemanderAutreHeure,
} from './rendez-vous.component';
import { PatientService } from '../../../core/services/patient.service';
import { AdminService } from '../../../core/services/admin.service';
import { SocketService } from '../../../core/services/socket.service';

const INFO: TeleconsultationInfoView = { ouverte: true, numeroUrgence: '117', structureUrgence: null, texteConsentement: null, etablissements: ['chu'], consultations: {}, aUnEmail: true };

const HEURE = Date.now() + 5 * 3_600_000;
const iso = (t: number) => new Date(t).toISOString();

const seance = (o: Partial<SeanceTeleconsultationView> = {}): SeanceTeleconsultationView => ({
  idRendezVous: 'rdv-1', prevuLe: iso(HEURE), dureeMinutes: 20,
  medecin: { id: 'm', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
  montantGnf: 150000, resteGnf: 0, idFacture: 'fv-1', payee: true,
  statut: 'PLANIFIE', presenceConfirmeeLe: null, entreSalleLe: null, dansLaSalle: false,
  salleOuvreLe: iso(HEURE - 5 * 60_000), salleFermeLe: iso(HEURE + 15 * 60_000),
  seanceDebutLe: null, seanceFinLe: null, relanceJusquA: iso(HEURE + 30 * 60_000), interrompueLe: null, raisonInterruption: null,
  regleAnnulation: { delaiHeures: 2, remboursementTardifPourcent: 30 }, limiteAnnulationLe: iso(HEURE - 2 * 3_600_000),
  annuleeLe: null, origineAnnulation: null, motifAnnulation: null, choixPatient: null, autreHeureDemandeeLe: null, absentLe: null, secondeChance: null,
  remboursements: [],
  ...o,
});

const demande = (s: SeanceTeleconsultationView): DemandeRendezVousView => ({
  id: 'd-1', motif: 'Toux', statut: 'ACCEPTEE', creeLe: '2026-12-11T08:00:00Z', mode: 'EN_LIGNE',
  patient: { id: 'p', prenom: 'A', nom: 'B', dateNaissance: '1990-01-01', sexe: 'F', telephone: '620' },
  structure: { id: 'chu', nom: 'Hôpital Donka', prefecture: 'Conakry' },
  seance: s,
});

function monter(s: SeanceTeleconsultationView) {
  const appels: string[] = [];
  const patient = {
    mesDemandesRendezVous: () => of({ success: true, data: [demande(s)] }),
    getMe: () => of({ success: true, data: { idStructurePreferee: 'chu' } }),
    infoTeleconsultation: () => of({ success: true, data: INFO }),
    annulerSeance: (id: string) => { appels.push('annuler:' + id); return of({ success: true, data: {} }); },
    demanderAutreHeure: (id: string) => { appels.push('autre-heure:' + id); return of({ success: true, data: {} }); },
    choisirApresAnnulation: (id: string, choix: string) => { appels.push(`choix:${id}:${choix}`); return of({ success: true, data: {} }); },
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [RendezVousComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: SocketService, useValue: { on: () => new Subject(), connecte: true } },
      { provide: PatientService, useValue: patient },
      { provide: AdminService, useValue: { getPublicStructures: () => of({ success: true, data: [] }) } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(RendezVousComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = async () => { await fixture.whenStable(); fixture.detectChanges(); };
  return { el, rendre, appels };
}

describe('les règles du lot T6 (fonctions)', () => {
  it('annuler jusqu’à l’heure ; sans frais jusqu’à la limite ; autre heure une fois, avant la limite', () => {
    const s = seance();
    expect(peutAnnulerSeance(s, HEURE - 60_000)).toBe(true);
    expect(peutAnnulerSeance(s, HEURE)).toBe(false);
    expect(peutAnnulerSeance({ ...s, statut: 'EN_CONSULTATION', seanceDebutLe: iso(HEURE) }, HEURE - 60_000)).toBe(false);
    expect(dansLeDelai(s, HEURE - 3 * 3_600_000)).toBe(true);
    expect(dansLeDelai(s, HEURE - 3_600_000)).toBe(false);
    expect(peutDemanderAutreHeure(s, HEURE - 3 * 3_600_000)).toBe(true);
    expect(peutDemanderAutreHeure(s, HEURE - 3_600_000)).toBe(false);
    expect(peutDemanderAutreHeure({ ...s, autreHeureDemandeeLe: iso(HEURE - 4 * 3_600_000) }, HEURE - 3 * 3_600_000)).toBe(false);
  });

  it('annulée, absent ; le choix après une annulation de la clinique, si payée', () => {
    expect(etatSalle(seance({ statut: 'ANNULE' }), HEURE)).toBe('ANNULEE');
    expect(etatSalle(seance({ statut: 'ABSENT' }), HEURE)).toBe('ABSENT');
    expect(doitChoisir(seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE' }))).toBe(true);
    expect(doitChoisir(seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE', payee: false }))).toBe(false);
    expect(doitChoisir(seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE', choixPatient: 'REPROGRAMMATION' }))).toBe(false);
    expect(doitChoisir(seance({ statut: 'ANNULE', origineAnnulation: 'PATIENT' }))).toBe(false);
  });

  it('le médecin a du retard : dans la salle, heure passée, pas d’appel', () => {
    const dedans = seance({ statut: 'PRESENT', dansLaSalle: true, entreSalleLe: iso(HEURE - 60_000) });
    expect(medecinEnRetard(dedans, HEURE - 1)).toBe(false);
    expect(medecinEnRetard(dedans, HEURE + 60_000)).toBe(true);
    expect(medecinEnRetard({ ...dedans, statut: 'EN_CONSULTATION', seanceDebutLe: iso(HEURE) }, HEURE + 60_000)).toBe(false);
  });
});

describe('la carte de la séance (lot T6)', () => {
  it('la règle de la clinique est montrée avant de payer', async () => {
    const { el, rendre } = monter(seance({ payee: false, resteGnf: 150000 }));
    await rendre();
    const regle = el.querySelector('[data-role="regle-annulation"]')!;
    expect(regle.textContent).toContain('Annulation sans frais jusqu’au');
    expect(regle.textContent).toContain('30 % remboursé');
    expect(el.querySelector('a[href="/patient/paiements"]')).not.toBeNull();
  });

  it('dans le délai : la confirmation dit que tout est rendu, puis annule', async () => {
    const { el, rendre, appels } = monter(seance());
    await rendre();
    el.querySelector<HTMLButtonElement>('[data-action="ouvrir-annulation"]')!.click();
    await rendre();
    expect(el.querySelector('[data-role="confirmer-annulation"]')!.textContent).toContain('tout ce que vous avez payé vous sera remboursé');
    el.querySelector<HTMLButtonElement>('[data-action="confirmer-annulation"]')!.click();
    expect(appels).toEqual(['annuler:rdv-1']);
  });

  it('hors délai : la confirmation dit le pourcentage de la clinique', async () => {
    const proche = Date.now() + 30 * 60_000;
    const { el, rendre } = monter(seance({ prevuLe: iso(proche), limiteAnnulationLe: iso(proche - 2 * 3_600_000) }));
    await rendre();
    expect(el.querySelector('[data-action="autre-heure"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-action="ouvrir-annulation"]')!.click();
    await rendre();
    expect(el.querySelector('[data-role="confirmer-annulation"]')!.textContent).toContain('30 %');
  });

  it('avant le délai : « Demander une autre heure », puis la demande est affichée', async () => {
    const { el, rendre, appels } = monter(seance());
    await rendre();
    el.querySelector<HTMLButtonElement>('[data-action="autre-heure"]')!.click();
    expect(appels).toEqual(['autre-heure:rdv-1']);

    const deja = monter(seance({ autreHeureDemandeeLe: iso(Date.now()) }));
    await deja.rendre();
    expect(deja.el.querySelector('[data-role="autre-heure-demandee"]')).not.toBeNull();
    expect(deja.el.querySelector('[data-action="autre-heure"]')).toBeNull();
  });

  it('annulée par la clinique : le patient choisit remboursement ou nouvelle heure', async () => {
    const { el, rendre, appels } = monter(seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE', motifAnnulation: 'MEDECIN_INDISPONIBLE' }));
    await rendre();
    expect(el.querySelector('[data-salle="annulee"]')!.textContent).toContain('La clinique a dû annuler');
    expect(el.querySelector('[data-action="ouvrir-annulation"]')).toBeNull();
    expect(el.querySelector('[data-role="payee"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-choix="REMBOURSEMENT"]')!.click();
    el.querySelector<HTMLButtonElement>('[data-choix="REPROGRAMMATION"]')!.click();
    expect(appels[0]).toBe('choix:rdv-1:REMBOURSEMENT');
  });

  it('annulée par la clinique : la date du remboursement automatique, 7 jours après l’annulation', async () => {
    const annuleeLe = '2026-12-12T08:00:00Z';
    const s = seance({ statut: 'ANNULE', origineAnnulation: 'CLINIQUE', motifAnnulation: 'FERMETURE', annuleeLe });
    expect(limiteDuChoix(s)).toBe('2026-12-19T08:00:00.000Z');
    expect(limiteDuChoix(seance())).toBeNull();
    const { el, rendre } = monter(s);
    await rendre();
    expect(el.querySelector('[data-role="choix-automatique"]')!.textContent).toContain('le remboursement entier sera fait automatiquement');
  });

  it('absent : pas de bouton de paiement, l’état du remboursement', async () => {
    const { el, rendre } = monter(seance({
      statut: 'ABSENT', absentLe: iso(HEURE + 16 * 60_000),
      remboursements: [{ numero: 'RS-1', raison: 'ABSENCE', montantGnf: 45000, statut: 'A_FAIRE', rembourseLe: null }],
    }));
    await rendre();
    expect(el.querySelector('[data-salle="absent"]')).not.toBeNull();
    expect(el.querySelector('a[href="/patient/paiements"]')).toBeNull();
    const r = el.querySelector('[data-role="remboursement"]')!;
    expect(r.getAttribute('data-statut')).toBe('A_FAIRE');
    expect(r.textContent).toContain('45');
    expect(el.querySelector('[data-role="paiement-tardif"]')).toBeNull();
  });

  it('paiement arrivé trop tard : le message, et chaque remboursement avec son état', async () => {
    const s = seance({
      statut: 'ABSENT', absentLe: iso(HEURE + 16 * 60_000),
      remboursements: [
        { numero: 'RS-1', raison: 'ABSENCE', montantGnf: 50000, statut: 'REMBOURSE', rembourseLe: '2026-12-21T09:00:00Z' },
        { numero: 'RS-2', raison: 'PAIEMENT_TARDIF', montantGnf: 100000, statut: 'A_FAIRE', rembourseLe: null },
      ],
    });
    expect(aUnPaiementTardif(s)).toBe(true);
    expect(aUnPaiementTardif(seance())).toBe(false);
    const { el, rendre } = monter(s);
    await rendre();
    expect(el.querySelector('[data-role="paiement-tardif"]')!.textContent).toContain('rendu en entier');
    const lignes = el.querySelectorAll('[data-role="remboursement"]');
    expect(lignes.length).toBe(2);
    expect(lignes[0].getAttribute('data-statut')).toBe('REMBOURSE');
    expect(lignes[1].getAttribute('data-raison')).toBe('PAIEMENT_TARDIF');
    expect(lignes[1].getAttribute('data-statut')).toBe('A_FAIRE');
  });

  it('dans la salle, l’heure passée sans appel : « Le médecin a du retard »', async () => {
    const t = Date.now();
    const { el, rendre } = monter(seance({
      prevuLe: iso(t - 3 * 60_000), statut: 'PRESENT', dansLaSalle: true, entreSalleLe: iso(t - 6 * 60_000),
      salleOuvreLe: iso(t - 8 * 60_000), salleFermeLe: iso(t + 12 * 60_000), relanceJusquA: iso(t + 27 * 60_000),
    }));
    await rendre();
    expect(el.querySelector('[data-salle="retard"]')!.textContent).toContain('Le médecin a du retard');
  });

  it('seconde chance : dite avant de payer, tant qu elle n a pas servi', async () => {
    const { el, rendre } = monter(seance({ payee: false, resteGnf: 150000 }));
    await rendre();
    expect(el.querySelector('[data-role="regle-seconde-chance"]')!.textContent).toContain('vous pouvez la refaire une fois, sans payer');
  });

  it('absent avec une seconde chance ouverte : le formulaire des disponibilites', async () => {
    const t = Date.now();
    const { el, rendre } = monter(seance({
      statut: 'ABSENT', absentLe: iso(t - 60_000),
      secondeChance: { jusquA: iso(t + 7 * 86_400_000), ouverte: true, demandeeLe: null, creneaux: [], vueLe: null, utiliseeLe: null, expireeLe: null },
    }));
    await rendre();
    expect(el.querySelector('[data-salle="absent"]')).not.toBeNull();
    expect(el.querySelector('app-seconde-chance [data-action="envoyer"]')).not.toBeNull();
    expect(el.querySelector('[data-role="regle-seconde-chance"]')).toBeNull();
  });

  it('absent sans seconde chance (non payee) : pas de formulaire', async () => {
    const { el, rendre } = monter(seance({ statut: 'ABSENT', payee: false }));
    await rendre();
    expect(el.querySelector('app-seconde-chance')).toBeNull();
  });

  it('la nouvelle heure de la seconde chance le dit', async () => {
    const t = Date.now();
    const { el, rendre } = monter(seance({
      prevuLe: iso(t + 3 * 86_400_000), limiteAnnulationLe: iso(t + 3 * 86_400_000 - 2 * 3_600_000),
      salleOuvreLe: iso(t + 3 * 86_400_000 - 5 * 60_000), salleFermeLe: iso(t + 3 * 86_400_000 + 15 * 60_000),
      secondeChance: { jusquA: iso(t - 86_400_000), ouverte: false, demandeeLe: iso(t - 2 * 86_400_000), creneaux: [], vueLe: iso(t - 2 * 86_400_000), utiliseeLe: iso(t - 86_400_000), expireeLe: null },
    }));
    await rendre();
    expect(el.querySelector('[data-role="seconde-chance-utilisee"]')!.textContent).toContain('seconde chance');
    expect(el.querySelector('[data-role="regle-seconde-chance"]')).toBeNull();
  });
});
