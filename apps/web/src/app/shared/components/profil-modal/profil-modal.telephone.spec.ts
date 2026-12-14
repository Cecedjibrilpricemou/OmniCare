// Le numero de telephone ne se change plus dans le formulaire du profil : il
// faut le mot de passe actuel, puis le code envoye a l'adresse e-mail du
// compte (A4). Le nouveau numero est tape deux fois.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of, throwError } from 'rxjs';

import { ProfilModalComponent } from './profil-modal.component';
import { AuthService } from '../../../core/services/auth.service';

function monter() {
  const appels = { profil: [] as unknown[], demande: [] as unknown[][], confirmation: [] as string[] };
  const auth = {
    currentUser: signal({ id: 'u1', prenom: 'Awa', nom: 'Diallo', telephone: '620100010', email: 'awa@exemple.gn', role: 'PATIENT' }),
    updateProfil: (dto: unknown) => { appels.profil.push(dto); return of({}); },
    demanderChangementTelephone: (tel: string, mdp: string) => {
      appels.demande.push([tel, mdp]);
      return of({ telephoneMasque: '•••••••99', emailMasque: 'a••@exemple.gn', expireDansMinutes: 10 });
    },
    confirmerChangementTelephone: (code: string) => { appels.confirmation.push(code); return of({}); },
  };
  TestBed.configureTestingModule({
    imports: [ProfilModalComponent],
    providers: [provideZonelessChangeDetection(), { provide: AuthService, useValue: auth }],
  });
  TestBed.overrideComponent(ProfilModalComponent, { set: { template: '' } });
  const fixture = TestBed.createComponent(ProfilModalComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, appels, auth };
}

describe('profil : changement de numero', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('le formulaire du profil n envoie plus le numero', () => {
    const { c, appels } = monter();
    c.saveProfil();
    expect(appels.profil[0]).toEqual({ prenom: 'Awa', nom: 'Diallo', email: 'awa@exemple.gn' });
  });

  it('exige le numero deux fois, identique, et le mot de passe avant de demander un code', () => {
    const { c } = monter();
    c.ouvrirChangementTel();
    c.nouveauTel.set('620999999');
    c.motDePasseTel.set('secret');
    expect(c.peutDemanderCodeTel()).toBe(false);
    expect(c.telsDifferents()).toBe(false);

    c.confirmationTel.set('620999998');
    expect(c.telsDifferents()).toBe(true);
    expect(c.peutDemanderCodeTel()).toBe(false);

    // Les espaces ne comptent pas.
    c.confirmationTel.set('620 99 99 99');
    expect(c.telsDifferents()).toBe(false);
    expect(c.peutDemanderCodeTel()).toBe(true);
  });

  it('A4 : sans adresse e-mail, le dit et ne demande pas de code', () => {
    const { c, auth } = monter();
    auth.currentUser.set({ ...auth.currentUser(), email: '' });
    c.ouvrirChangementTel();
    c.nouveauTel.set('620999999');
    c.confirmationTel.set('620999999');
    c.motDePasseTel.set('secret');
    expect(c.sansEmailTel()).toBe(true);
    expect(c.peutDemanderCodeTel()).toBe(false);
  });

  it('demande le code, oublie le mot de passe, puis confirme avec six chiffres', () => {
    const { c, appels } = monter();
    c.ouvrirChangementTel();
    c.nouveauTel.set(' 620999999 ');
    c.confirmationTel.set('620999999');
    c.motDePasseTel.set('secret');

    c.demanderCodeTel();

    expect(appels.demande).toEqual([['620999999', 'secret']]);
    expect(c.motDePasseTel()).toBe('');
    expect(c.etapeTel()).toBe('code');

    c.codeTel.set('12345');
    expect(c.peutConfirmerTel()).toBe(false);
    c.codeTel.set('123456');
    c.confirmerCodeTel();
    expect(appels.confirmation).toEqual(['123456']);
    expect(c.etapeTel()).toBe('ferme');
  });

  // EF-01-08 : le nom d'un professionnel dont l'ordre est verifie.
  it('verrouille le nom quand l ordre est verifie, et seulement alors', () => {
    const { c, auth } = monter();
    expect(c.nomVerrouille()).toBe(false);
    auth.currentUser.set({ ...auth.currentUser(), role: 'MEDECIN', ordreVerifieLe: '2026-10-01T00:00:00.000Z' } as never);
    expect(c.nomVerrouille()).toBe(true);
  });

  it('montre l erreur du serveur et reste a l etape', () => {
    const { c, auth } = monter();
    auth.demanderChangementTelephone = () => throwError(() => ({ error: { error: 'Mot de passe incorrect' } }));
    c.ouvrirChangementTel();
    c.nouveauTel.set('620999999');
    c.confirmationTel.set('620999999');
    c.motDePasseTel.set('faux');

    c.demanderCodeTel();

    expect(c.errorMsg()).toBe('Mot de passe incorrect');
    expect(c.etapeTel()).toBe('saisie');
  });
});
