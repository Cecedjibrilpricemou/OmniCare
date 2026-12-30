// 2026-12-30 : un patient cree par Google choisit son premier mot de passe
// sans donner d'ancien. Les autres comptes donnent toujours l'ancien.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { ProfilModalComponent } from './profil-modal.component';
import { AuthService } from '../../../core/services/auth.service';

function monter(motDePasseChoisi: boolean | undefined) {
  const auth = {
    currentUser: signal({ id: 'u1', prenom: 'Awa', nom: 'Camara', telephone: '620000001', role: 'PATIENT', motDePasseChoisi }),
    changerMotDePasse: vi.fn(() => of({})),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ProfilModalComponent],
    providers: [provideZonelessChangeDetection(), { provide: AuthService, useValue: auth }],
  });
  TestBed.overrideComponent(ProfilModalComponent, { set: { template: '' } });
  const fixture = TestBed.createComponent(ProfilModalComponent);
  fixture.detectChanges();
  const c = fixture.componentInstance;
  c.passwordForm = { ancienMotDePasse: '', nouveauMotDePasse: 'Kola-Bleue-83', confirmation: 'Kola-Bleue-83' };
  return { c, auth };
}

describe('profil : premier mot de passe apres Google', () => {
  it('cree par Google : le nouveau mot de passe seul', () => {
    const { c, auth } = monter(false);
    expect(c.sansAncien()).toBe(true);
    c.savePassword();
    expect(auth.changerMotDePasse).toHaveBeenCalledWith({ nouveauMotDePasse: 'Kola-Bleue-83' });
  });

  it.each([true, undefined])('motDePasseChoisi=%s : l ancien reste obligatoire', (choisi) => {
    const { c, auth } = monter(choisi);
    expect(c.sansAncien()).toBe(false);
    c.savePassword();
    expect(auth.changerMotDePasse).not.toHaveBeenCalled();
  });
});
