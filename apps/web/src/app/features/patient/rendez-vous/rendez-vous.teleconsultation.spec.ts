// Lot T1 (2026-12-11) : la demande de consultation en ligne.
//
// Le patient choisit « En ligne », puis passe par les signes d'urgence, les
// questions, le test de l'appareil, le conseil et les conditions. Un signe
// d'urgence arrete tout sans rien envoyer ; le conseil ne bloque pas ; sans
// conditions acceptees, rien ne part.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CreerDemandeRendezVousDto, DemandeRendezVousView, SeancePatientView, SeanceTeleconsultationView, TeleconsultationInfoView } from '@baobaoheath/shared-types';

import { RendezVousComponent } from './rendez-vous.component';
import { PatientService } from '../../../core/services/patient.service';
import { AdminService } from '../../../core/services/admin.service';
import { SocketService } from '../../../core/services/socket.service';
import { etatSalle } from './rendez-vous.component';

const TEXTE = {
  id: 'texte-1', scope: 'TELECONSULTATION' as const, langue: 'fr', version: 1,
  titre: 'Conditions de la consultation en ligne', corps: 'Rien n’est enregistré.', publieLe: '2026-12-11T00:00:00Z',
  dansUneAutreLangue: false,
};

function monter(info: TeleconsultationInfoView, demandes: DemandeRendezVousView[] = []) {
  const envois: CreerDemandeRendezVousDto[] = [];
  const salle: string[] = [];
  const patient = {
    entrerDansLaSalle: (id: string) => { salle.push('entrer:' + id); return of({ success: true, data: {} }); },
    quitterLaSalle: (id: string) => { salle.push('quitter:' + id); return of({ success: true, data: {} }); },
    declarerConstantes: (id: string, dto: { temperature: number | null; poidsKg: number | null }) => {
      salle.push(`constantes:${id}:${dto.temperature}:${dto.poidsKg}`); return of({ success: true, data: {} });
    },
    mesDemandesRendezVous: () => of({ success: true, data: demandes }),
    getMe: () => of({ success: true, data: { idStructurePreferee: 'chu' } }),
    creerDemandeRendezVous: (dto: CreerDemandeRendezVousDto) => { envois.push(dto); return of({ success: true, data: {} }); },
    infoTeleconsultation: () => of({ success: true, data: info }),
    serveursTeleconsultation: () => of({ success: true, data: { iceServers: [] } }),
    testDebitTeleconsultation: () => of(new Blob()),
  };
  TestBed.configureTestingModule({
    imports: [RendezVousComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: SocketService, useValue: { on: () => new Subject(), connecte: true } },
      { provide: PatientService, useValue: patient },
      { provide: AdminService, useValue: { getPublicStructures: () => of({ success: true, data: [{ id: 'chu', nom: 'Hôpital Donka', prefecture: 'Conakry', type: 'CHU' }] }) } },
      { provide: ToastrService, useValue: { success() {}, error() {}, warning() {}, info() {} } },
    ],
  });
  const fixture = TestBed.createComponent(RendezVousComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = async () => { await fixture.whenStable(); fixture.detectChanges(); };
  const bouton = (texte: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.includes(texte));
  const cliquer = async (texte: string) => { bouton(texte)!.click(); await rendre(); };
  const radioEnLigne = () => el.querySelector<HTMLInputElement>('input[name="rdv-mode"][value="EN_LIGNE"]')!;
  const preparerFormulaire = async () => {
    await cliquer('Demander');
    await rendre();
    const t = el.querySelector<HTMLTextAreaElement>('#rdv-motif')!;
    t.value = 'Toux depuis une semaine';
    t.dispatchEvent(new Event('input'));
    radioEnLigne().click();
    await rendre();
  };
  const repondre = async () => {
    for (const [nom, valeur] of [['rdv-appareil', 'ANDROID'], ['rdv-connexion', 'WIFI'], ['rdv-montrer', 'OUI']]) {
      el.querySelector<HTMLInputElement>(`input[name="${nom}"][value="${valeur}"]`)!.click();
    }
    el.querySelectorAll<HTMLInputElement>('input[name="rdv-calme"]')[0].click();
    await rendre();
  };
  return { el, rendre, bouton, cliquer, radioEnLigne, preparerFormulaire, repondre, envois, salle, c: fixture.componentInstance };
}

/** Lot T7 : les consultations en ligne de la clinique, avec leur prix. */
const CONSULTATIONS = {
  chu: [
    { id: 'c-gen', libelle: 'Consultation générale', prixGnf: 50000 },
    { id: 'c-spe', libelle: 'Consultation de spécialiste', prixGnf: 100000 },
  ],
};

const OUVERTE: TeleconsultationInfoView = {
  ouverte: true, numeroUrgence: '117', structureUrgence: null, texteConsentement: TEXTE, etablissements: ['chu'],
  consultations: CONSULTATIONS, aUnEmail: true,
};

describe('demande de consultation en ligne', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('« En ligne » est grisé tant que la consultation en ligne est fermée', async () => {
    const { cliquer, radioEnLigne, rendre, el } = monter({ ouverte: false, numeroUrgence: '', structureUrgence: null, texteConsentement: null, etablissements: [], consultations: {}, aUnEmail: true });
    await cliquer('Demander');
    await rendre();
    expect(radioEnLigne().disabled).toBe(true);
    expect(el.textContent).toContain('Pas encore disponible');
  });

  it('un signe d’urgence arrête la demande : rien n’est envoyé, le numéro est affiché', async () => {
    const { preparerFormulaire, cliquer, el, envois } = monter(OUVERTE);
    await preparerFormulaire();
    await cliquer('Continuer');
    expect(el.textContent).toContain('Avez-vous en ce moment');
    await cliquer('Oui, j’ai l’un de ces signes');
    expect(el.textContent).toContain('Faites-vous soigner tout de suite');
    expect(el.querySelector<HTMLAnchorElement>('a[href="tel:117"]')).not.toBeNull();
    expect(el.textContent).toContain('n’a pas été envoyée');
    expect(envois).toEqual([]);
  });

  it('le parcours complet envoie les réponses, le test, la version acceptée et la consultation choisie', async () => {
    const { preparerFormulaire, cliquer, repondre, el, envois, c, rendre } = monter(OUVERTE);
    await preparerFormulaire();
    await cliquer('Continuer');
    await cliquer('Non, aucun de ces signes');
    await repondre();
    await cliquer('Continuer');
    // Le test : on simule un test réussi plutôt que d’ouvrir une caméra.
    c.testAppareil.set('OK');
    await rendre();
    await cliquer('Continuer');
    // Tout est bon : pas de conseil, directement les conditions.
    expect(el.textContent).toContain('Conditions de la consultation en ligne');
    const versChoix = el.querySelector<HTMLButtonElement>('[data-action="vers-choix"]')!;
    expect(versChoix.disabled).toBe(true);
    el.querySelector<HTMLInputElement>('.bb-rdvp__accepte-case input')!.click();
    await rendre();
    expect(versChoix.disabled).toBe(false);
    versChoix.click();
    await rendre();

    // Lot T7 — dernière étape : les consultations de la clinique, avec leur prix.
    expect(el.textContent).toContain('Choisissez votre consultation');
    expect(el.textContent).toContain('Consultation de spécialiste');
    expect(el.querySelectorAll('[data-consultation]')).toHaveLength(2);
    const envoyer = el.querySelector<HTMLButtonElement>('[data-action="envoyer-en-ligne"]')!;
    expect(envoyer.disabled).toBe(true);
    el.querySelector<HTMLInputElement>('[data-consultation="c-spe"]')!.click();
    await rendre();
    expect(envoyer.disabled).toBe(false);
    envoyer.click();
    expect(envois).toEqual([{
      motif: 'Toux depuis une semaine', idStructure: 'chu', mode: 'EN_LIGNE',
      preparation: { appareil: 'ANDROID', connexion: 'WIFI', endroitCalme: true, peutMontrer: 'OUI', testAppareil: 'OK' },
      idTexteConsentement: 'texte-1', aucunSigneUrgence: true, idActeEnLigne: 'c-spe',
    }]);
  });

  it('une seule consultation proposée : elle est déjà choisie', async () => {
    const { c } = monter({ ...OUVERTE, consultations: { chu: [CONSULTATIONS.chu[0]!] } });
    c.idStructure.set('chu');
    c.accepte.set(true);
    c.allerAuChoix();
    expect(c.etape()).toBe('consultation');
    expect(c.idActeEnLigne()).toBe('c-gen');
  });

  it('sans test, le cabinet est conseillé, mais on peut continuer en ligne', async () => {
    const { preparerFormulaire, cliquer, repondre, el } = monter(OUVERTE);
    await preparerFormulaire();
    await cliquer('Continuer');
    await cliquer('Non, aucun de ces signes');
    await repondre();
    await cliquer('Continuer');
    await cliquer('Passer le test');
    expect(el.textContent).toContain('Nous vous conseillons plutôt le cabinet');
    expect(el.textContent).toContain('Vous n’avez pas testé votre appareil.');
    await cliquer('Continuer en ligne');
    expect(el.textContent).toContain('Conditions de la consultation en ligne');
  });

  it('suivre le conseil ramène au cabinet en gardant le motif', async () => {
    const { preparerFormulaire, cliquer, repondre, el, c, bouton } = monter(OUVERTE);
    await preparerFormulaire();
    await cliquer('Continuer');
    await cliquer('Non, aucun de ces signes');
    await repondre();
    await cliquer('Continuer');
    await cliquer('Passer le test');
    await cliquer('Passer au cabinet');
    expect(c.mode()).toBe('CABINET');
    expect(el.querySelector<HTMLTextAreaElement>('#rdv-motif')!.value).toBe('Toux depuis une semaine');
    expect(bouton('Envoyer')).toBeDefined();
  });

  it('« Continuer » reste grisé tant que les questions ne sont pas toutes répondues', async () => {
    const { preparerFormulaire, cliquer, el } = monter(OUVERTE);
    await preparerFormulaire();
    await cliquer('Continuer');
    await cliquer('Non, aucun de ces signes');
    const continuer = [...el.querySelectorAll<HTMLButtonElement>('.bb-rdvp__actions button')].at(-1)!;
    expect(continuer.disabled).toBe(true);
  });

  // Demande de l'utilisateur (2026-12-11) : sans numéro d'urgence, l'écran dit
  // clairement d'aller à l'hôpital ou au centre de santé le plus proche, sans lien d'appel.
  it('sans numéro d’urgence : aller au soin le plus proche, aucun lien d’appel', async () => {
    const { preparerFormulaire, cliquer, el, envois } = monter({ ...OUVERTE, numeroUrgence: '' });
    await preparerFormulaire();
    await cliquer('Continuer');
    await cliquer('Oui, j’ai l’un de ces signes');
    expect(el.textContent).toContain('Faites-vous soigner tout de suite');
    expect(el.textContent).toContain('rendez-vous à l’hôpital ou au centre de santé le plus proche');
    expect(el.querySelector('a[href^="tel:"]')).toBeNull();
    expect(el.textContent).not.toContain('Appeler le');
    expect(envois).toEqual([]);
  });

  // Demande de l'utilisateur (2026-12-12) : le numéro montré est celui des
  // urgences de la clinique du patient, avec son nom.
  it('avec la clinique du patient : son nom et son numéro d’urgence sont affichés', async () => {
    const { preparerFormulaire, cliquer, el, envois } = monter({ ...OUVERTE, numeroUrgence: '622000000', structureUrgence: 'Clinique Pasteur' });
    await preparerFormulaire();
    await cliquer('Continuer');
    await cliquer('Oui, j’ai l’un de ces signes');
    const lien = el.querySelector<HTMLAnchorElement>('a[href="tel:622000000"]');
    expect(lien).not.toBeNull();
    expect(lien!.textContent).toContain('Appeler les urgences de Clinique Pasteur : 622000000');
    expect(envois).toEqual([]);
  });

  // Lot T2 : l'ouverture à deux niveaux, le pays et l'établissement.
  it('« En ligne » est grisé pour un établissement qui ne la propose pas', async () => {
    const { cliquer, radioEnLigne, rendre, el } = monter({ ...OUVERTE, etablissements: ['autre-clinique'] });
    await cliquer('Demander');
    await rendre();
    expect(radioEnLigne().disabled).toBe(true);
    expect(el.textContent).toContain('Cet établissement ne la propose pas.');
  });
});

// Lot T2 : la séance fixée, son paiement et l'invitation à ajouter un e-mail.
describe('la séance en ligne fixée', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const acceptee = (payee: boolean): DemandeRendezVousView => ({
    id: 'd-1', motif: 'Toux', statut: 'ACCEPTEE', creeLe: '2026-12-11T08:00:00Z', mode: 'EN_LIGNE',
    patient: { id: 'p', prenom: 'A', nom: 'B', dateNaissance: '1990-01-01', sexe: 'F', telephone: '620' },
    structure: { id: 'chu', nom: 'Hôpital Donka', prefecture: 'Conakry' },
    seance: {
      idRendezVous: 'rdv-1', prevuLe: '2026-12-20T10:00:00Z', dureeMinutes: 20,
      medecin: { id: 'm', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
      montantGnf: 150000, resteGnf: payee ? 0 : 150000, idFacture: 'fv-1', payee,
      statut: 'PLANIFIE', presenceConfirmeeLe: null, entreSalleLe: null, dansLaSalle: false,
      salleOuvreLe: '2026-12-20T09:55:00Z', salleFermeLe: '2026-12-20T10:15:00Z',
      seanceDebutLe: null, seanceFinLe: null, relanceJusquA: '2026-12-20T10:30:00Z', interrompueLe: null, raisonInterruption: null,
      regleAnnulation: { delaiHeures: 2, remboursementTardifPourcent: 0 }, limiteAnnulationLe: '2026-12-20T08:00:00Z', annuleeLe: null, origineAnnulation: null, motifAnnulation: null, choixPatient: null, autreHeureDemandeeLe: null, absentLe: null, secondeChance: null, remboursements: [], temperatureDeclaree: null, poidsDeclareKg: null,
    },
  });

  it('non payée : « À payer avant l’heure de la séance » et un lien vers les paiements', async () => {
    const { el, rendre } = monter(OUVERTE, [acceptee(false)]);
    await rendre();
    const seance = el.querySelector('[data-role="seance"]')!;
    expect(seance.textContent).toContain('Consultation en ligne le');
    expect(seance.textContent).toContain('Dr Mamadou Diallo');
    expect(seance.querySelector('[data-role="a-payer"]')!.textContent).toContain('À payer avant l’heure de la séance');
    expect(seance.querySelector('a[href="/patient/paiements"]')).not.toBeNull();
    expect(seance.querySelector('[data-role="sans-email"]')).toBeNull();
  });

  it('payée : plus rien à payer', async () => {
    const { el, rendre } = monter(OUVERTE, [acceptee(true)]);
    await rendre();
    expect(el.querySelector('[data-role="payee"]')).not.toBeNull();
    expect(el.querySelector('[data-role="a-payer"]')).toBeNull();
  });

  it('sans e-mail : l’invitation à en ajouter un, vers le profil', async () => {
    const { el, rendre } = monter({ ...OUVERTE, aUnEmail: false }, [acceptee(false)]);
    await rendre();
    const invitation = el.querySelector('[data-role="sans-email"]')!;
    expect(invitation.textContent).toContain('Ajoutez une adresse e-mail');
    expect(invitation.querySelector('a[href="/patient/profil"]')).not.toBeNull();
  });
});

// Lot T3 (2026-12-12) : la salle d'attente, de H-5 à H+15, séance payée.
describe('la salle d’attente', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const base: SeanceTeleconsultationView = {
    idRendezVous: 'rdv-1', prevuLe: '2026-12-20T10:00:00Z', dureeMinutes: 20,
    medecin: { id: 'm', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
    montantGnf: 150000, resteGnf: 0, idFacture: 'fv-1', payee: true,
    statut: 'PLANIFIE', presenceConfirmeeLe: null, entreSalleLe: null, dansLaSalle: false,
    salleOuvreLe: '2026-12-20T09:55:00Z', salleFermeLe: '2026-12-20T10:15:00Z',
    seanceDebutLe: null, seanceFinLe: null, relanceJusquA: '2026-12-20T10:30:00Z', interrompueLe: null, raisonInterruption: null,
    regleAnnulation: { delaiHeures: 2, remboursementTardifPourcent: 0 }, limiteAnnulationLe: '2026-12-20T08:00:00Z', annuleeLe: null, origineAnnulation: null, motifAnnulation: null, choixPatient: null, autreHeureDemandeeLe: null, absentLe: null, secondeChance: null, remboursements: [],
  };
  const t = (iso: string) => new Date(iso).getTime();

  it('suit la fenêtre, le paiement et la présence', () => {
    expect(etatSalle(base, t('2026-12-20T09:50:00Z'))).toBe('BIENTOT');
    expect(etatSalle(base, t('2026-12-20T09:55:00Z'))).toBe('OUVERTE');
    expect(etatSalle({ ...base, payee: false, resteGnf: 150000 }, t('2026-12-20T10:00:00Z'))).toBe('A_PAYER');
    expect(etatSalle({ ...base, statut: 'PRESENT', entreSalleLe: '2026-12-20T09:58:00Z', dansLaSalle: true }, t('2026-12-20T10:20:00Z'))).toBe('DEDANS');
    expect(etatSalle({ ...base, statut: 'PRESENT', entreSalleLe: '2026-12-20T09:58:00Z' }, t('2026-12-20T10:05:00Z'))).toBe('SORTI');
    expect(etatSalle(base, t('2026-12-20T10:16:00Z'))).toBe('FERMEE');
    expect(etatSalle({ ...base, statut: 'TERMINE' }, t('2026-12-20T10:00:00Z'))).toBe('AUCUN');
  });

  const demande = (seance: SeanceTeleconsultationView): DemandeRendezVousView => ({
    id: 'd-1', motif: 'Toux', statut: 'ACCEPTEE', creeLe: '2026-12-11T08:00:00Z', mode: 'EN_LIGNE',
    patient: { id: 'p', prenom: 'A', nom: 'B', dateNaissance: '1990-01-01', sexe: 'F', telephone: '620' },
    structure: { id: 'chu', nom: 'Hôpital Donka', prefecture: 'Conakry' },
    seance,
  });

  it('dans la fenêtre : « Je suis dans la salle » entre dans la salle', async () => {
    const maintenant = Date.now();
    const ouverte = { ...base, prevuLe: new Date(maintenant).toISOString(), salleOuvreLe: new Date(maintenant - 300_000).toISOString(), salleFermeLe: new Date(maintenant + 900_000).toISOString() };
    const { el, rendre, salle } = monter(OUVERTE, [demande(ouverte)]);
    await rendre();
    const bouton = el.querySelector<HTMLButtonElement>('[data-salle="entrer"]')!;
    expect(bouton.textContent).toContain('Je suis dans la salle');
    bouton.click();
    expect(salle).toEqual(['entrer:rdv-1']);
  });

  it('dans la salle : l’heure d’arrivée, la présence confirmée, et quitter', async () => {
    const dedans = { ...base, statut: 'PRESENT' as const, entreSalleLe: '2026-12-20T09:58:00Z', dansLaSalle: true, presenceConfirmeeLe: '2026-12-20T09:59:00Z' };
    const { el, rendre, salle } = monter(OUVERTE, [demande(dedans)]);
    await rendre();
    const bloc = el.querySelector('[data-salle="dedans"]')!;
    expect(bloc.textContent).toContain('Vous êtes dans la salle d’attente');
    expect(bloc.querySelector('[data-salle="confirmee"]')).not.toBeNull();
    expect(bloc.textContent).toContain('Rien n’est enregistré');
    el.querySelector<HTMLButtonElement>('[data-salle="quitter"]')!.click();
    expect(salle).toEqual(['quitter:rdv-1']);
  });

  it('avant H-5 : « La salle ouvre à », pas de bouton', async () => {
    const plusTard = { ...base, salleOuvreLe: new Date(Date.now() + 3_600_000).toISOString(), salleFermeLe: new Date(Date.now() + 5_000_000).toISOString() };
    const { el, rendre } = monter(OUVERTE, [demande(plusTard)]);
    await rendre();
    expect(el.querySelector('[data-salle="bientot"]')!.textContent).toContain('La salle ouvre à');
    expect(el.querySelector('[data-salle="entrer"]')).toBeNull();
  });
});


// Lot T4 (2026-12-12) : la séance vidéo vue du patient.
describe('la séance vidéo', () => {
  beforeEach(() => TestBed.resetTestingModule());

  const maintenant = Date.now();
  const base: SeancePatientView = {
    idRendezVous: 'rdv-1', prevuLe: new Date(maintenant - 5 * 60_000).toISOString(), dureeMinutes: 20,
    medecin: { id: 'm', prenom: 'Mamadou', nom: 'Diallo', role: 'MEDECIN' },
    montantGnf: 150000, resteGnf: 0, idFacture: 'fv-1', payee: true,
    statut: 'PRESENT', presenceConfirmeeLe: null, entreSalleLe: new Date(maintenant - 6 * 60_000).toISOString(), dansLaSalle: true,
    salleOuvreLe: new Date(maintenant - 10 * 60_000).toISOString(), salleFermeLe: new Date(maintenant + 10 * 60_000).toISOString(),
    seanceDebutLe: null, seanceFinLe: null, relanceJusquA: new Date(maintenant + 25 * 60_000).toISOString(),
    interrompueLe: null, raisonInterruption: null,
    regleAnnulation: { delaiHeures: 2, remboursementTardifPourcent: 0 }, limiteAnnulationLe: '2026-12-20T08:00:00Z', annuleeLe: null, origineAnnulation: null, motifAnnulation: null, choixPatient: null, autreHeureDemandeeLe: null, absentLe: null, secondeChance: null, remboursements: [], temperatureDeclaree: null, poidsDeclareKg: null,
  };
  const demande = (seance: SeanceTeleconsultationView): DemandeRendezVousView => ({
    id: 'd-1', motif: 'Toux', statut: 'ACCEPTEE', creeLe: '2026-12-11T08:00:00Z', mode: 'EN_LIGNE',
    patient: { id: 'p', prenom: 'A', nom: 'B', dateNaissance: '1990-01-01', sexe: 'F', telephone: '620' },
    structure: { id: 'chu', nom: 'Hôpital Donka', prefecture: 'Conakry' },
    seance,
  });

  it('etatSalle : en consultation, terminée, interrompue', () => {
    expect(etatSalle({ ...base, statut: 'EN_CONSULTATION' }, maintenant)).toBe('EN_CONSULTATION');
    expect(etatSalle({ ...base, statut: 'TERMINE', seanceDebutLe: base.prevuLe, seanceFinLe: new Date(maintenant).toISOString() }, maintenant)).toBe('TERMINEE');
    expect(etatSalle({ ...base, statut: 'INTERROMPU', raisonInterruption: 'COUPURE' }, maintenant)).toBe('INTERROMPUE');
    // Une séance close sans avoir commencé (ancienne règle) reste sans bloc.
    expect(etatSalle({ ...base, statut: 'TERMINE' }, maintenant)).toBe('AUCUN');
  });

  it('dans la salle : il peut déclarer sa température et son poids', async () => {
    const { el, rendre, salle, c } = monter(OUVERTE, [demande(base)]);
    await rendre();
    el.querySelector<HTMLButtonElement>('[data-salle="ouvrir-constantes"]')!.click();
    await rendre();
    c.temperature = 38.2;
    c.poidsKg = null;
    c.envoyerConstantes(base);
    expect(salle).toEqual(['constantes:rdv-1:38.2:null']);
  });

  it('appel coupé pendant la consultation : il peut rappeler le médecin jusqu’à la limite', async () => {
    const enCours = { ...base, statut: 'EN_CONSULTATION' as const, seanceDebutLe: base.prevuLe };
    const { el, rendre, c } = monter(OUVERTE, [demande(enCours)]);
    await rendre();
    expect(c.peutRappeler(enCours)).toBe(true);
    expect(el.textContent).toContain('Rappeler le médecin');
    expect(c.peutRappeler({ ...enCours, relanceJusquA: new Date(maintenant - 60_000).toISOString() })).toBe(false);
  });

  it('terminée : un résumé sans contenu médical (date, durée, médecin)', async () => {
    const finie = { ...base, statut: 'TERMINE' as const, seanceDebutLe: new Date(maintenant - 20 * 60_000).toISOString(), seanceFinLe: new Date(maintenant - 5 * 60_000).toISOString() };
    const { el, rendre, c } = monter(OUVERTE, [demande(finie)]);
    await rendre();
    expect(c.dureeSeance(finie)).toBe(15);
    expect(el.textContent).toContain('15 min');
    expect(el.textContent).toContain('Dr Mamadou Diallo');
    expect(el.textContent).not.toContain('Toux depuis');
  });

  it('interrompue : une nouvelle heure sans nouveau paiement', async () => {
    const coupee = { ...base, statut: 'INTERROMPU' as const, raisonInterruption: 'VIDEO_REQUISE' as const };
    const { el, rendre } = monter(OUVERTE, [demande(coupee)]);
    await rendre();
    expect(el.textContent).toContain('sans nouveau paiement');
  });
});
