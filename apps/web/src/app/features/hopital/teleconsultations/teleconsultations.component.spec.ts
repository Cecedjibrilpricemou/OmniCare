// Lot T2 (2026-12-11) : l'onglet « Téléconsultations » de l'accueil.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { Subject, of } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';
import type { DemandeRendezVousView, SeanceAccueilView } from '@baobaoheath/shared-types';

import { TeleconsultationsComponent, annulable, raisonAReprogrammer, versIso } from './teleconsultations.component';
import { HopitalService } from '../../../core/services/hopital.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { SocketService } from '../../../core/services/socket.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const DEMANDE: DemandeRendezVousView = {
  id: 'd-1', motif: 'Toux depuis une semaine', statut: 'EN_ATTENTE', creeLe: '2026-12-11T08:00:00Z', mode: 'EN_LIGNE',
  patient: { id: 'p', prenom: 'Aissatou', nom: 'Bah', dateNaissance: '1990-01-01', sexe: 'F', telephone: '620' },
  structure: { id: 's', nom: 'Clinique A', prefecture: 'Conakry' },
  preparation: {
    appareil: 'ANDROID', connexion: 'WIFI', endroitCalme: false, peutMontrer: 'OUI', testAppareil: 'NON_FAIT',
    conseilCabinet: true, raisonsConseil: ['PAS_D_ENDROIT_CALME', 'TEST_NON_FAIT'], consentiLe: '2026-12-11T08:00:00Z', versionConsentement: 1,
  },
};

const SEANCE = (payee: boolean, salle: Partial<SeanceAccueilView> = {}): SeanceAccueilView => ({
  idRendezVous: payee ? 'r-2' : 'r-1', prevuLe: '2026-12-20T10:00:00Z', dureeMinutes: 20, statut: 'PLANIFIE',
  presenceConfirmeeLe: null, entreSalleLe: null, dansLaSalle: false,
  salleOuvreLe: '2026-12-20T09:55:00Z', salleFermeLe: '2026-12-20T10:15:00Z',
  seanceDebutLe: null, seanceFinLe: null, relanceJusquA: '2026-12-20T10:30:00Z', interrompueLe: null, raisonInterruption: null,
  regleAnnulation: { delaiHeures: 2, remboursementTardifPourcent: 0 }, limiteAnnulationLe: '2026-12-20T08:00:00Z', annuleeLe: null, origineAnnulation: null, motifAnnulation: null, choixPatient: null, autreHeureDemandeeLe: null, absentLe: null, secondeChance: null, remboursements: [],
  medecin: { id: 'm', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
  patient: { id: 'p', prenom: 'Aissatou', nom: 'Bah' },
  montantGnf: 150000, resteGnf: payee ? 0 : 150000, idFacture: 'fv', payee,
  ...salle,
});

function monter(seances: SeanceAccueilView[] = [SEANCE(false), SEANCE(true)]) {
  const evenements = new Subject<unknown>();
  const hopital = {
    confirmerPresenceEnLigne: vi.fn(() => of({ success: true, data: seances[0] })),
    corrigerPresenceEnLigne: vi.fn(() => of({ success: true, data: seances[0] })),
    demandesEnLigne: vi.fn(() => of({ success: true, data: [DEMANDE] })),
    seancesEnLigne: vi.fn(() => of({ success: true, data: seances })),
    listerMedecins: vi.fn(() => of({ success: true, data: [{ id: 'm', prenom: 'Mamadou', nom: 'Diallo', specialite: null }] })),
    accepterEnLigne: vi.fn(() => of({ success: true, data: DEMANDE })),
    refuserEnLigne: vi.fn(() => of({ success: true, data: DEMANDE })),
    reprogrammerSeanceEnLigne: vi.fn(() => of({ success: true, data: seances[0] })),
    annulerSeanceEnLigne: vi.fn(() => of({ success: true, data: seances })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [TeleconsultationsComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: HopitalService, useValue: hopital },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: SocketService, useValue: { on: vi.fn(() => evenements), connecte: true } },
    ],
  });
  const fixture = TestBed.createComponent(TeleconsultationsComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, hopital, evenements };
}

describe('onglet Téléconsultations', () => {
  it('montre la demande, ses réponses et le conseil donné au patient', () => {
    const { el } = monter();
    expect(el.textContent).toContain('Aissatou Bah');
    expect(el.textContent).toContain('PATIENT.RDV.TELE.APPAREIL.ANDROID');
    expect(el.textContent).toContain('HOPITAL.TELE.TEST.NON_FAIT');
    expect(el.textContent).toContain('HOPITAL.TELE.CONSEIL_CABINET');
  });

  it('accepte seulement avec un médecin et une heure', () => {
    const { c, hopital } = monter();
    expect(c.peutAccepter(DEMANDE)).toBe(false);
    c.choix['d-1'] = 'm';
    expect(c.peutAccepter(DEMANDE)).toBe(false);
    c.heures['d-1'] = '2026-12-20T10:00';
    expect(c.peutAccepter(DEMANDE)).toBe(true);
    c.accepter(DEMANDE);
    expect(hopital.accepterEnLigne).toHaveBeenCalledWith('d-1', { idMedecin: 'm', prevuLe: new Date('2026-12-20T10:00').toISOString() });
  });

  // 2026-12-26 : le prix vu par le patient est fige ; on peut le baisser, avec un motif.
  it('baisser le prix : plus bas que le prix vu, avec un motif, puis envoye', () => {
    const { c, hopital } = monter();
    const d = { ...DEMANDE, consultationEnLigne: { libelle: 'Consultation en ligne', prixGnf: 30000 } };
    c.choix['d-1'] = 'm';
    c.heures['d-1'] = '2026-12-20T10:00';
    c.basculerBaisse(d);
    expect(c.peutAccepter(d)).toBe(false);
    c.prixBaisses['d-1'] = 30000;
    c.motifsPrix['d-1'] = 'Patient demuni';
    expect(c.peutAccepter(d)).toBe(false);
    c.prixBaisses['d-1'] = 20000;
    expect(c.peutAccepter(d)).toBe(true);
    c.accepter(d);
    expect(hopital.accepterEnLigne).toHaveBeenCalledWith('d-1', expect.objectContaining({ prixGnf: 20000, motifPrix: 'Patient demuni' }));
  });

  it('refermer la baisse : le prix vu part tel quel', () => {
    const { c, hopital } = monter();
    const d = { ...DEMANDE, consultationEnLigne: { libelle: 'Consultation en ligne', prixGnf: 30000 } };
    c.choix['d-1'] = 'm';
    c.heures['d-1'] = '2026-12-20T10:00';
    c.basculerBaisse(d);
    c.prixBaisses['d-1'] = 20000;
    c.basculerBaisse(d);
    c.accepter(d);
    expect(hopital.accepterEnLigne).toHaveBeenCalledWith('d-1', { idMedecin: 'm', prevuLe: new Date('2026-12-20T10:00').toISOString() });
  });

  it('refuse seulement avec un motif', () => {
    const { c, hopital } = monter();
    c.motifs['d-1'] = 'non';
    c.refuser(DEMANDE);
    expect(hopital.refuserEnLigne).not.toHaveBeenCalled();
    c.motifs['d-1'] = '  Aucun médecin disponible  ';
    c.refuser(DEMANDE);
    expect(hopital.refuserEnLigne).toHaveBeenCalledWith('d-1', 'Aucun médecin disponible');
  });

  it('les séances à venir disent payée ou à payer', () => {
    const { el } = monter();
    expect(el.querySelectorAll('.bb-htele__seance')).toHaveLength(2);
    expect(el.querySelector('.bb-htele__badge--attente')!.textContent).toContain('HOPITAL.TELE.A_PAYER');
    expect(el.querySelector('.bb-htele__badge--ok')!.textContent).toContain('HOPITAL.TELE.PAYEE');
    expect(el.textContent).toContain('Dr Mamadou Diallo');
  });

  it('versIso refuse une valeur vide ou fausse', () => {
    expect(versIso('')).toBeNull();
    expect(versIso('pas une date')).toBeNull();
    expect(versIso('2026-12-20T10:00')).toBe(new Date('2026-12-20T10:00').toISOString());
  });
});

// Lot T3 (2026-12-12) : la présence est notée au clic du patient ; l'accueil
// confirme ou corrige (« pas arrivé »).
describe('salle d’attente vue de l’accueil', () => {
  const dedans = SEANCE(true, { statut: 'PRESENT', entreSalleLe: '2026-12-20T09:58:00Z', dansLaSalle: true });

  it('montre le patient dans la salle, avec confirmer et pas arrivé', () => {
    const { el, hopital, c } = monter([dedans]);
    expect(el.textContent).toContain('HOPITAL.TELE.DANS_LA_SALLE');
    (el.querySelector('[data-action="confirmer"]') as HTMLButtonElement).click();
    expect(hopital.confirmerPresenceEnLigne).toHaveBeenCalledWith('r-2');
    c.enCours.set(null);
    (el.querySelector('[data-action="corriger"]') as HTMLButtonElement).click();
    expect(hopital.corrigerPresenceEnLigne).toHaveBeenCalledWith('r-2');
  });

  it('une présence confirmée ne se confirme plus, et un patient sorti se voit', () => {
    const { el } = monter([{ ...dedans, dansLaSalle: false, presenceConfirmeeLe: '2026-12-20T09:59:00Z' }]);
    expect(el.querySelector('[data-role="confirmee"]')).not.toBeNull();
    expect(el.querySelector('[data-action="confirmer"]')).toBeNull();
    expect(el.textContent).toContain('HOPITAL.TELE.SORTI_DE_LA_SALLE');
  });

  it('se recharge quand un rendez-vous change en direct', async () => {
    const { hopital, evenements } = monter([dedans]);
    hopital.seancesEnLigne.mockClear();
    evenements.next({ idRendezVous: 'r-2' });
    await new Promise((r) => setTimeout(r, 350));
    expect(hopital.seancesEnLigne).toHaveBeenCalled();
  });
});


// Lot T4 (2026-12-12) : une séance interrompue est reprogrammée par l'accueil,
// sur la même facture : aucun nouveau paiement.
describe('séance interrompue vue de l’accueil', () => {
  const interrompue = SEANCE(true, { statut: 'INTERROMPU', interrompueLe: '2026-12-20T10:05:00Z', raisonInterruption: 'VIDEO_REQUISE' });

  it('montre la raison et dit qu’il n’y a pas de nouvelle facture', () => {
    const { el } = monter([interrompue]);
    const bloc = el.querySelector('[data-role="interrompue"]')!;
    expect(bloc.textContent).toContain('HOPITAL.TELE.INTERROMPUE_VIDEO_REQUISE');
    expect(bloc.textContent).toContain('HOPITAL.TELE.SANS_NOUVELLE_FACTURE');
    expect(el.querySelector('[data-action="confirmer"]')).toBeNull();
  });

  it('reprogramme seulement avec une nouvelle heure', () => {
    const { c, hopital } = monter([interrompue]);
    expect(c.peutReprogrammer(interrompue)).toBe(false);
    c.reprogrammer(interrompue);
    expect(hopital.reprogrammerSeanceEnLigne).not.toHaveBeenCalled();
    c.nouvellesHeures['r-2'] = '2026-12-21T09:00';
    c.reprogrammer(interrompue);
    expect(hopital.reprogrammerSeanceEnLigne).toHaveBeenCalledWith('r-2', { prevuLe: new Date('2026-12-21T09:00').toISOString() });
  });

  it('une séance qui n’est pas interrompue ne se reprogramme pas ici', () => {
    const { c, el } = monter([SEANCE(true)]);
    c.nouvellesHeures['r-2'] = '2026-12-21T09:00';
    expect(c.peutReprogrammer(SEANCE(true))).toBe(false);
    expect(el.querySelector('[data-role="interrompue"]')).toBeNull();
  });

  it('sans raison connue, on dit « pas faite à temps »', () => {
    const { el } = monter([{ ...interrompue, raisonInterruption: null }]);
    expect(el.textContent).toContain('HOPITAL.TELE.INTERROMPUE_NON_FAITE');
  });
});

// Lot T6 (2026-12-12) : annuler avec un motif de la liste ; reprogrammer une
// autre heure demandée ou un report choisi ; voir l'état du remboursement.
describe('annulations et reports (lot T6)', () => {
  it('annuler : motif obligatoire, choisi dans la liste', async () => {
    const { el, c, fixture, hopital } = monter([SEANCE(true)]);
    const s = SEANCE(true);
    expect(annulable(s)).toBe(true);
    el.querySelector<HTMLButtonElement>('[data-action="ouvrir-annulation"]')!.click();
    fixture.detectChanges();
    const options = [...el.querySelectorAll('[data-role="motif-annulation"] option')].map((o) => o.textContent!.trim());
    expect(options).toEqual(['HOPITAL.TELE.MOTIF_CHOISIR', 'HOPITAL.TELE.MOTIF_MEDECIN_INDISPONIBLE', 'HOPITAL.TELE.MOTIF_PROBLEME_TECHNIQUE', 'HOPITAL.TELE.MOTIF_FERMETURE', 'HOPITAL.TELE.MOTIF_AUTRE']);
    expect(el.textContent).toContain('HOPITAL.TELE.ANNULER_AIDE_PAYEE');
    c.annuler(s);
    expect(hopital.annulerSeanceEnLigne).not.toHaveBeenCalled();
    c.motifsAnnulation['r-2'] = 'MEDECIN_INDISPONIBLE';
    c.annuler(s);
    expect(hopital.annulerSeanceEnLigne).toHaveBeenCalledWith('r-2', { motif: 'MEDECIN_INDISPONIBLE' });
  });

  it('une séance commencée ou close ne s’annule pas', () => {
    expect(annulable(SEANCE(true, { statut: 'EN_CONSULTATION', seanceDebutLe: '2026-12-20T10:01:00Z' }))).toBe(false);
    expect(annulable(SEANCE(true, { statut: 'ANNULE' }))).toBe(false);
    const { el } = monter([SEANCE(true, { statut: 'ABSENT' })]);
    expect(el.querySelector('[data-action="ouvrir-annulation"]')).toBeNull();
  });

  it('reprogramme une autre heure demandée et un report choisi, pas une annulation sans choix', () => {
    expect(raisonAReprogrammer(SEANCE(true, { autreHeureDemandeeLe: '2026-12-15T08:00:00Z' }))).toBe('AUTRE_HEURE');
    expect(raisonAReprogrammer(SEANCE(true, { statut: 'ANNULE', origineAnnulation: 'CLINIQUE', choixPatient: 'REPROGRAMMATION' }))).toBe('REPORT_CHOISI');
    expect(raisonAReprogrammer(SEANCE(true, { statut: 'ANNULE', origineAnnulation: 'CLINIQUE' }))).toBeNull();
    expect(raisonAReprogrammer(SEANCE(true, { statut: 'ANNULE', origineAnnulation: 'PATIENT' }))).toBeNull();

    const autre = SEANCE(true, { autreHeureDemandeeLe: '2026-12-15T08:00:00Z' });
    const { el, c, hopital } = monter([autre]);
    expect(el.querySelector('[data-role="interrompue"]')!.getAttribute('data-raison')).toBe('AUTRE_HEURE');
    expect(el.textContent).toContain('HOPITAL.TELE.AUTRE_HEURE');
    c.nouvellesHeures['r-2'] = '2026-12-21T09:00';
    c.reprogrammer(autre);
    expect(hopital.reprogrammerSeanceEnLigne).toHaveBeenCalledWith('r-2', { prevuLe: new Date('2026-12-21T09:00').toISOString() });
  });

  it('annulée par la clinique : le motif, le choix attendu ; absent ; remboursement', () => {
    const { el } = monter([
      SEANCE(true, { statut: 'ANNULE', origineAnnulation: 'CLINIQUE', motifAnnulation: 'FERMETURE' }),
      SEANCE(false, { statut: 'ABSENT', remboursements: [{ numero: 'RS-1', raison: 'ABSENCE', montantGnf: 30000, statut: 'A_FAIRE', rembourseLe: null }] }),
    ]);
    expect(el.querySelector('[data-role="annulee"]')!.textContent).toContain('HOPITAL.TELE.ANNULEE_CLINIQUE');
    expect(el.querySelector('[data-role="choix-attendu"]')).not.toBeNull();
    expect(el.querySelector('[data-role="absent"]')).not.toBeNull();
    expect(el.querySelector('[data-role="remboursement"]')!.textContent).toContain('HOPITAL.TELE.REMBOURSEMENT_A_FAIRE');
  });

  it('un paiement arrivé trop tard : un badge par remboursement', () => {
    const { el } = monter([
      SEANCE(false, { statut: 'ABSENT', remboursements: [
        { numero: 'RS-1', raison: 'ABSENCE', montantGnf: 50000, statut: 'REMBOURSE', rembourseLe: '2026-12-21T09:00:00Z' },
        { numero: 'RS-2', raison: 'PAIEMENT_TARDIF', montantGnf: 100000, statut: 'A_FAIRE', rembourseLe: null },
      ] }),
    ]);
    const badges = el.querySelectorAll('[data-role="remboursement"]');
    expect(badges.length).toBe(2);
    expect(badges[1].getAttribute('data-raison')).toBe('PAIEMENT_TARDIF');
  });

  it('seconde chance : en attente des disponibilites, puis a reprogrammer avec les creneaux du patient', () => {
    const base = { jusquA: '2026-12-27T10:16:00Z', vueLe: null, utiliseeLe: null, expireeLe: null };
    const attente = SEANCE(true, { statut: 'ABSENT', secondeChance: { ...base, ouverte: true, demandeeLe: null, creneaux: [] } });
    const recue = SEANCE(true, {
      idRendezVous: 'r-3', statut: 'ABSENT',
      secondeChance: { ...base, ouverte: false, demandeeLe: '2026-12-21T10:00:00Z', creneaux: [{ date: '2026-12-23', moment: 'MATIN' }, { date: '2026-12-24', moment: 'SOIR' }] },
    });
    expect(raisonAReprogrammer(attente)).toBeNull();
    expect(raisonAReprogrammer(recue)).toBe('SECONDE_CHANCE');
    expect(raisonAReprogrammer({ ...recue, secondeChance: { ...recue.secondeChance!, expireeLe: '2026-12-28T00:00:00Z' } })).toBeNull();

    const { el, c, hopital } = monter([attente, recue]);
    expect(el.querySelector('[data-role="seconde-chance-attente"]')).not.toBeNull();
    const bloc = el.querySelector('[data-role="interrompue"][data-raison="SECONDE_CHANCE"]')!;
    expect(bloc.querySelectorAll('[data-role="creneau-patient"]').length).toBe(2);
    c.nouvellesHeures['r-3'] = '2026-12-23T09:00';
    c.reprogrammer(recue);
    expect(hopital.reprogrammerSeanceEnLigne).toHaveBeenCalledWith('r-3', { prevuLe: new Date('2026-12-23T09:00').toISOString() });
  });
});
