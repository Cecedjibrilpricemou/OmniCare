// Lot T1 (2026-12-11) : la demande de consultation en ligne.
//
// Le patient choisit « En ligne », puis passe par les signes d'urgence, les
// questions, le test de l'appareil, le conseil et les conditions. Un signe
// d'urgence arrete tout sans rien envoyer ; le conseil ne bloque pas ; sans
// conditions acceptees, rien ne part.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CreerDemandeRendezVousDto, DemandeRendezVousView, TeleconsultationInfoView } from '@baobaoheath/shared-types';

import { RendezVousComponent } from './rendez-vous.component';
import { PatientService } from '../../../core/services/patient.service';
import { AdminService } from '../../../core/services/admin.service';

const TEXTE = {
  id: 'texte-1', scope: 'TELECONSULTATION' as const, langue: 'fr', version: 1,
  titre: 'Conditions de la consultation en ligne', corps: 'Rien n’est enregistré.', publieLe: '2026-12-11T00:00:00Z',
  dansUneAutreLangue: false,
};

function monter(info: TeleconsultationInfoView, demandes: DemandeRendezVousView[] = []) {
  const envois: CreerDemandeRendezVousDto[] = [];
  const patient = {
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
  return { el, rendre, bouton, cliquer, radioEnLigne, preparerFormulaire, repondre, envois, c: fixture.componentInstance };
}

const OUVERTE: TeleconsultationInfoView = {
  ouverte: true, numeroUrgence: '117', texteConsentement: TEXTE, etablissements: ['chu'], aUnEmail: true,
};

describe('demande de consultation en ligne', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('« En ligne » est grisé tant que la consultation en ligne est fermée', async () => {
    const { cliquer, radioEnLigne, rendre, el } = monter({ ouverte: false, numeroUrgence: '', texteConsentement: null, etablissements: [], aUnEmail: true });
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
    expect(el.textContent).toContain('Allez tout de suite aux urgences');
    expect(el.querySelector<HTMLAnchorElement>('a[href="tel:117"]')).not.toBeNull();
    expect(el.textContent).toContain('n’a pas été envoyée');
    expect(envois).toEqual([]);
  });

  it('le parcours complet envoie les réponses, le test et la version acceptée', async () => {
    const { preparerFormulaire, cliquer, repondre, el, envois, c, rendre, bouton } = monter(OUVERTE);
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
    const envoyer = bouton('Envoyer')!;
    expect(envoyer.disabled).toBe(true);
    el.querySelector<HTMLInputElement>('.bb-rdvp__accepte-case input')!.click();
    await rendre();
    expect(envoyer.disabled).toBe(false);
    envoyer.click();
    expect(envois).toEqual([{
      motif: 'Toux depuis une semaine', idStructure: 'chu', mode: 'EN_LIGNE',
      preparation: { appareil: 'ANDROID', connexion: 'WIFI', endroitCalme: true, peutMontrer: 'OUI', testAppareil: 'OK' },
      idTexteConsentement: 'texte-1', aucunSigneUrgence: true,
    }]);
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
  // clairement d'aller aux urgences les plus proches, sans lien d'appel.
  it('sans numéro d’urgence : aller aux urgences les plus proches, aucun lien d’appel', async () => {
    const { preparerFormulaire, cliquer, el, envois } = monter({ ...OUVERTE, numeroUrgence: '' });
    await preparerFormulaire();
    await cliquer('Continuer');
    await cliquer('Oui, j’ai l’un de ces signes');
    expect(el.textContent).toContain('Allez tout de suite aux urgences');
    expect(el.textContent).toContain('rendez-vous aux urgences les plus proches');
    expect(el.querySelector('a[href^="tel:"]')).toBeNull();
    expect(el.textContent).not.toContain('Appeler le');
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
