// Securite S1c : la section « Appareils » de « Mon profil », commune a tous
// les comptes.
//
// Ce que ce fichier tient :
//   - cet appareil vient en tete, marque, et n'a pas de bouton « Deconnecter » ;
//   - deconnecter un autre appareil le retire de la liste ;
//   - « Deconnecter partout ailleurs » ne laisse que cet appareil ;
//   - seul sur son compte, la personne le lit et ne voit pas le bouton general ;
//   - une erreur s'affiche, la liste reste.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { SessionAppareilView } from '@baobaoheath/shared-types';

import { AppareilsConnectesComponent } from './appareils-connectes.component';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, params?: Record<string, string | number>): string {
    return params ? `${cle} ${Object.values(params).join(' ')}` : cle;
  }
}

const ICI: SessionAppareilView = {
  id: 's-ici', navigateur: 'Chrome', systeme: 'Android', ipAdresse: '10.0.0.1',
  ouverteLe: '2026-12-01T08:00:00.000Z', derniereActivite: '2026-12-06T10:00:00.000Z', courante: true,
};
const PC: SessionAppareilView = {
  id: 's-pc', navigateur: 'Edge', systeme: 'Windows', ipAdresse: null,
  ouverteLe: '2026-12-02T08:00:00.000Z', derniereActivite: '2026-12-06T11:00:00.000Z', courante: false,
};
const INCONNU: SessionAppareilView = { ...PC, id: 's-x', navigateur: null, systeme: null };

async function monter(sessions: SessionAppareilView[] = [PC, ICI]) {
  const auth = {
    mesSessions: vi.fn(() => of(sessions)),
    fermerSession: vi.fn(() => of({ success: true })),
    fermerLesAutresSessions: vi.fn(() => of({ success: true, data: { fermees: 1 } })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AppareilsConnectesComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AuthService, useValue: auth },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(AppareilsConnectesComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, auth };
}

const lignes = (el: HTMLElement) => Array.from(el.querySelectorAll('.bb-appareils__item'));

describe('mon profil : appareils connectes', () => {
  it('cet appareil en tete, marque, sans bouton pour le fermer', async () => {
    const { el } = await monter();
    const [premiere, seconde] = lignes(el);
    expect(premiere.textContent).toContain('PROFIL_MODAL.APPAREILS_SUR Chrome Android');
    expect(premiere.textContent).toContain('PROFIL_MODAL.APPAREILS_CET_APPAREIL');
    expect(premiere.querySelector('.bb-appareils__deconnecter')).toBeNull();
    expect(premiere.textContent).toContain('10.0.0.1');
    expect(seconde.textContent).toContain('PROFIL_MODAL.APPAREILS_SUR Edge Windows');
    expect(seconde.querySelector('.bb-appareils__deconnecter')).not.toBeNull();
    // Pas d'adresse connue : pas de ligne vide.
    expect(seconde.textContent).not.toContain('PROFIL_MODAL.APPAREILS_IP');
  });

  it('un telephone a l icone du telephone, un ordinateur celle de l ecran', async () => {
    const { el } = await monter();
    const [ici, pc] = lignes(el);
    expect(ici.querySelector('i')?.className).toContain('pi-mobile');
    expect(pc.querySelector('i')?.className).toContain('pi-desktop');
  });

  it('un appareil que l en-tete ne decrit pas', async () => {
    const { c } = await monter([ICI, INCONNU]);
    expect(c.libelle(INCONNU)).toBe('PROFIL_MODAL.APPAREILS_INCONNU');
  });

  it('deconnecter un autre appareil le retire de la liste', async () => {
    const { el, fixture, auth } = await monter();
    (el.querySelector('.bb-appareils__deconnecter') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(auth.fermerSession).toHaveBeenCalledWith('s-pc');
    expect(lignes(el)).toHaveLength(1);
    expect(el.textContent).toContain('PROFIL_MODAL.APPAREILS_FERME');
    expect(el.textContent).toContain('PROFIL_MODAL.APPAREILS_SEUL');
  });

  it('« Deconnecter partout ailleurs » ne laisse que cet appareil', async () => {
    const { el, fixture, auth } = await monter([ICI, PC, { ...PC, id: 's-autre' }]);
    (el.querySelector('.bb-appareils__tous') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(auth.fermerLesAutresSessions).toHaveBeenCalledTimes(1);
    expect(lignes(el)).toHaveLength(1);
    expect(el.textContent).toContain('PROFIL_MODAL.APPAREILS_TOUS_FERMES');
    expect(el.querySelector('.bb-appareils__tous')).toBeNull();
  });

  it('seul sur son compte : il le lit, sans bouton general', async () => {
    const { el } = await monter([ICI]);
    expect(el.textContent).toContain('PROFIL_MODAL.APPAREILS_SEUL');
    expect(el.querySelector('.bb-appareils__tous')).toBeNull();
  });

  it('une erreur s affiche, la liste reste', async () => {
    const { el, fixture, auth } = await monter();
    auth.fermerSession.mockReturnValueOnce(throwError(() => ({ status: 500, error: { error: 'Panne' } })));
    (el.querySelector('.bb-appareils__deconnecter') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Panne');
    expect(lignes(el)).toHaveLength(2);
  });

  it('deja fermee ailleurs : la liste est relue', async () => {
    const { el, fixture, auth } = await monter();
    auth.fermerSession.mockReturnValueOnce(throwError(() => ({ status: 404, error: { error: 'Session introuvable' } })));
    (el.querySelector('.bb-appareils__deconnecter') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(auth.mesSessions).toHaveBeenCalledTimes(2);
  });
});
