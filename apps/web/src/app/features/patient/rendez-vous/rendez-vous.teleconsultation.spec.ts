// Lot T1 (2026-12-11) : la demande de consultation en ligne.
//
// Le patient choisit « En ligne », puis passe par les signes d'urgence, les
// questions, le test de l'appareil, le conseil et les conditions. Un signe
// d'urgence arrete tout sans rien envoyer ; le conseil ne bloque pas ; sans
// conditions acceptees, rien ne part.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { CreerDemandeRendezVousDto, TeleconsultationInfoView } from '@baobaoheath/shared-types';

import { RendezVousComponent } from './rendez-vous.component';
import { PatientService } from '../../../core/services/patient.service';
import { AdminService } from '../../../core/services/admin.service';

const TEXTE = {
  id: 'texte-1', scope: 'TELECONSULTATION' as const, langue: 'fr', version: 1,
  titre: 'Conditions de la consultation en ligne', corps: 'Rien n’est enregistré.', publieLe: '2026-12-11T00:00:00Z',
  dansUneAutreLangue: false,
};

function monter(info: TeleconsultationInfoView) {
  const envois: CreerDemandeRendezVousDto[] = [];
  const patient = {
    mesDemandesRendezVous: () => of({ success: true, data: [] }),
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

const OUVERTE: TeleconsultationInfoView = { ouverte: true, numeroUrgence: '117', texteConsentement: TEXTE };

describe('demande de consultation en ligne', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('« En ligne » est grisé tant que la consultation en ligne est fermée', async () => {
    const { cliquer, radioEnLigne, rendre, el } = monter({ ouverte: false, numeroUrgence: '', texteConsentement: null });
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
});
