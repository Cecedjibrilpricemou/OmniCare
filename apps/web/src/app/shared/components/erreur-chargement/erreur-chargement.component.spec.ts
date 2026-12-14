// A2 : quand un chargement n'aboutit pas, l'ecran le dit au lieu de montrer
// une liste vide.
//
// Ce que ce fichier tient :
//   - messageDErreur : hors ligne -> « serveur injoignable » ; message de l'API
//     repris tel quel ; sinon le texte par defaut ;
//   - le bandeau montre le message et rend la main par « Reessayer » ;
//   - sur un vrai ecran (les assures de l'assureur) : l'echec montre le
//     bandeau et pas « aucun assure », « Reessayer » relance et la liste revient.
import { TestBed } from '@angular/core/testing';
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ErreurChargementComponent } from './erreur-chargement.component';
import { CLE_ERREUR_CHARGEMENT, messageDErreur } from '../../utils/erreur-http';
import { AssureurAssuresComponent } from '../../../features/assureur/assures/assures.component';
import { AssureurService } from '../../../core/services/assureur.service';

const i18n = { t: (cle: string) => `[${cle}]` };

describe('messageDErreur', () => {
  it('hors ligne (statut 0) : le serveur est injoignable', () => {
    expect(messageDErreur(new HttpErrorResponse({ status: 0 }), i18n)).toBe('[AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE]');
  });

  it("reprend le message de l'API quand il y en a un", () => {
    const err = new HttpErrorResponse({ status: 403, error: { success: false, error: 'Accès refusé.' } });
    expect(messageDErreur(err, i18n)).toBe('Accès refusé.');
  });

  it('sinon, le texte par defaut (ou celui demande)', () => {
    expect(messageDErreur(new HttpErrorResponse({ status: 500, error: '<html>' }), i18n)).toBe(`[${CLE_ERREUR_CHARGEMENT}]`);
    expect(messageDErreur(new HttpErrorResponse({ status: 500, error: { error: '   ' } }), i18n)).toBe(`[${CLE_ERREUR_CHARGEMENT}]`);
    expect(messageDErreur(null, i18n, 'AUTRE.CLE')).toBe('[AUTRE.CLE]');
  });
});

@Component({
  standalone: true,
  imports: [ErreurChargementComponent],
  template: `<app-erreur-chargement [message]="message()" (reessayer)="clics = clics + 1" />`,
})
class HoteComponent {
  readonly message = signal('Le serveur ne répond pas.');
  clics = 0;
}

describe('ErreurChargementComponent', () => {
  it('montre le message et rend la main par « Reessayer »', async () => {
    TestBed.configureTestingModule({ imports: [HoteComponent], providers: [provideZonelessChangeDetection()] });
    const f = TestBed.createComponent(HoteComponent);
    await f.whenStable();
    const el: HTMLElement = f.nativeElement;
    const bandeau = el.querySelector('[data-role="erreur-chargement"]')!;
    expect(bandeau.getAttribute('role')).toBe('alert');
    expect(bandeau.textContent).toContain('Le serveur ne répond pas.');
    (el.querySelector('[data-action="reessayer"]') as HTMLButtonElement).click();
    expect(f.componentInstance.clics).toBe(1);
  });
});

describe('Un ecran dont le chargement echoue (assures de l\'assureur)', () => {
  it("montre le bandeau, pas « aucun assure », et « Reessayer » relance", async () => {
    const mesAssures = vi.fn()
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500, error: { success: false, error: 'Erreur du serveur.' } })))
      .mockReturnValueOnce(of({ success: true, data: [] }));
    TestBed.configureTestingModule({
      imports: [AssureurAssuresComponent],
      providers: [provideZonelessChangeDetection(), { provide: AssureurService, useValue: { mesAssures } }],
    });
    const f = TestBed.createComponent(AssureurAssuresComponent);
    f.detectChanges();
    await f.whenStable();
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('[data-role="erreur-chargement"]')?.textContent).toContain('Erreur du serveur.');
    expect(el.querySelector('.bb-asr__vide')).toBeNull();

    (el.querySelector('[data-action="reessayer"]') as HTMLButtonElement).click();
    await f.whenStable();
    expect(mesAssures).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[data-role="erreur-chargement"]')).toBeNull();
    expect(el.querySelector('.bb-asr__vide')).not.toBeNull();
  });
});
