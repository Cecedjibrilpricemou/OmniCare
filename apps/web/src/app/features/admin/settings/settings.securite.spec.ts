// 2026-12-28 : le code d'application des admins de structure, vu de l'ecran.
// Ce qui compte : l'interrupteur seul ne change rien, il ouvre la
// confirmation ; rien ne part sans mot de passe et code a 6 chiffres ;
// l'etat affiche est celui que l'API rend ; un refus garde l'ancien etat.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type { ModifierSecuriteConnexionDto, ParametresSystemeView, SecuriteConnexionView } from '@baobaoheath/shared-types';

import { SettingsComponent } from './settings.component';
import { AdminService } from '../../../core/services/admin.service';
import { PlateformeService } from '../../../shared/services/plateforme.service';

const PARAMS = {
  identite: { nom: 'KÈNÈYA', pays: 'Guinée', devise: 'GNF', slogan: '' },
  facturation: { paiementOrangeMoney: true, paiementMomo: false },
  securite: {}, alertes: {}, sync: {},
  prescription: { dureeValiditeJours: 90, dureeValiditeReglementeJours: 28, longueurCodeVerification: 6, renouvellementsMax: 6, signatureObligatoire: false },
  pharmacie: { categoriesExigeantOrdonnance: [] },
  zones: {},
  pays: { code: 'GN', nom: 'Guinée', indicatifTelephone: '+224', longueurNumero: 9, niveaux: [], niveauBase: '', niveauElargissement: '' },
  modifieLe: null, idModifiePar: null, decoupageFige: false, deviseFigee: false,
} as unknown as ParametresSystemeView;

function etat(actif: boolean): SecuriteConnexionView {
  return { codeApplicationStructures: actif, depuis: actif ? '2026-12-28T10:00:00.000Z' : null, structures: { total: 12, configures: 5 } };
}

function monter(refus?: string) {
  const envois: ModifierSecuriteConnexionDto[] = [];
  const succes: string[] = [];
  const admin = {
    getParametres: () => of({ success: true, data: structuredClone(PARAMS) }),
    updateParametres: () => of({ success: true, data: structuredClone(PARAMS) }),
    getSecuriteConnexion: () => of({ success: true, data: etat(false) }),
    modifierSecuriteConnexion: (dto: ModifierSecuriteConnexionDto) => {
      envois.push(dto);
      return refus
        ? throwError(() => ({ error: { error: refus } }))
        : of({ success: true, data: etat(dto.codeApplicationStructures) });
    },
  };
  TestBed.configureTestingModule({
    imports: [SettingsComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: AdminService, useValue: admin },
      { provide: PlateformeService, useValue: { appliquer() {} } },
      { provide: ToastrService, useValue: { success(m: string) { succes.push(m); }, error() {} } },
    ],
  });
  const fixture = TestBed.createComponent(SettingsComponent);
  fixture.componentInstance.setTab('securite');
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = () => { fixture.detectChanges(); return el; };
  return { c: fixture.componentInstance, el, rendre, envois, succes };
}

describe('parametres : code d application des admins de structure', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('montre les trois facons de se connecter, et le nombre d admins de structure equipes', () => {
    const { el } = monter();
    const texte = el.textContent ?? '';
    expect(texte).toContain('Administrateurs de la plateforme');
    expect(texte).toContain('Administrateurs de structure');
    expect(texte).toContain('Autres professionnels');
    expect(texte).not.toContain('Code de connexion par email (OTP)');
    const ligne = el.querySelector('[data-testid="connexion-structures"]')!;
    expect(ligne.textContent).toContain('5 sur 12');
    expect(ligne.querySelector('a')?.getAttribute('href')).toBe('/admin/comptes');
  });

  it('basculer n envoie rien : la confirmation s ouvre ; annuler la referme', () => {
    const { c, el, rendre, envois } = monter();
    expect(el.querySelector('[data-testid="connexion-confirmer"]')).toBeNull();
    c.demanderChangementConnexion(true);
    expect(rendre().querySelector('[data-testid="connexion-confirmer"]')).not.toBeNull();
    expect(envois).toHaveLength(0);
    c.annulerChangementConnexion();
    expect(rendre().querySelector('[data-testid="connexion-confirmer"]')).toBeNull();
  });

  it('sans mot de passe ou sans 6 chiffres, rien ne part', () => {
    const { c, envois } = monter();
    c.demanderChangementConnexion(true);
    c.connexionCode = '123456';
    c.confirmerChangementConnexion();
    c.connexionMotDePasse = 'secret';
    c.connexionCode = '12345';
    c.confirmerChangementConnexion();
    expect(envois).toHaveLength(0);
  });

  it('confirme : l etat rendu par l API s affiche, les champs se vident', () => {
    const { c, el, rendre, envois, succes } = monter();
    c.demanderChangementConnexion(true);
    c.connexionMotDePasse = 'secret';
    c.connexionCode = ' 123456 ';
    c.confirmerChangementConnexion();
    expect(envois).toEqual([{ codeApplicationStructures: true, motDePasse: 'secret', code: '123456' }]);
    expect(c.connexion()?.codeApplicationStructures).toBe(true);
    expect(c.connexionVoulue()).toBeNull();
    expect(c.connexionMotDePasse).toBe('');
    expect(succes).toHaveLength(1);
    expect(rendre().querySelector('[data-testid="connexion-confirmer"]')).toBeNull();
    expect(el.textContent).toContain('Application d\'authentification exigée');
  });

  it('refus de l API : le message s affiche, l etat ne change pas, le code se vide', () => {
    const { c, rendre } = monter('Mot de passe incorrect.');
    c.demanderChangementConnexion(true);
    c.connexionMotDePasse = 'faux';
    c.connexionCode = '123456';
    c.confirmerChangementConnexion();
    expect(c.connexion()?.codeApplicationStructures).toBe(false);
    expect(c.connexionVoulue()).toBe(true);
    expect(c.connexionCode).toBe('');
    expect(c.connexionMotDePasse).toBe('faux');
    expect(rendre().querySelector('[role="alert"]')?.textContent).toContain('Mot de passe incorrect.');
  });
});
