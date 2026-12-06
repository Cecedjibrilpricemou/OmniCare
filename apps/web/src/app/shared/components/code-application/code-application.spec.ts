// Securite S1d : la mise en place du code d'application et l'onglet du profil.
//
// Ce que ce fichier tient :
//   - la mise en place va dans l'ordre : installer, scanner, codes de secours ;
//   - la cle reste lisible pour qui ne peut pas scanner ;
//   - le back-office ne s'ouvre qu'une fois les codes de secours notes ;
//   - un code faux laisse a l'etape, avec le message du serveur ;
//   - le profil dit l'etat, previent quand il reste peu de codes, et en cree
//     de nouveaux contre le code de l'application.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal, type Type } from '@angular/core';
import type { EtatCodeApplicationView } from '@baobaoheath/shared-types';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { MiseEnPlaceCodeApplicationComponent } from './mise-en-place-code-application.component';
import { CodeApplicationProfilComponent } from './code-application-profil.component';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, params?: Record<string, string | number>): string {
    return params ? `${cle} ${Object.values(params).join(' ')}` : cle;
  }
}

const CODES = ['AAAA-BBBB', 'CCCC-DDDD', 'EEEE-FFFF', 'GGGG-HHHH', 'JJJJ-KKKK', 'MMMM-NNNN', 'PPPP-QQQQ', 'RRRR-SSSS', 'TTTT-UUUU', 'VVVV-WWWW'];

function maquetteAuth() {
  return {
    currentUser: signal({ id: 'adm-1', prenom: 'Mamadou', nom: 'Sow', role: 'ADMIN_NATIONAL' }),
    preparerCodeApplication: vi.fn(() => of({
      lienOtpauth: 'otpauth://totp/K:mamadou?secret=JBSWY3DPEHPK3PXP&issuer=K', cle: 'JBSW Y3DP EHPK 3PXP',
    })),
    activerCodeApplication: vi.fn(() => of({ codes: CODES })),
    terminerMiseEnPlaceCodeApplication: vi.fn(() => of({})),
    etatCodeApplication: vi.fn(() => of<EtatCodeApplicationView>({ actif: true, activeLe: '2026-12-06T10:00:00.000Z', codesSecoursRestants: 7 })),
    regenererCodesSecours: vi.fn(() => of({ codes: CODES })),
    logout: vi.fn(),
  };
}

async function monter<T>(composant: Type<T>, auth = maquetteAuth()) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [composant],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AuthService, useValue: auth },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(composant);
  fixture.detectChanges();
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const rendre = async () => { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); return el; };
  return { c: fixture.componentInstance, el, auth, rendre };
}

const bouton = (el: HTMLElement, texte: string) =>
  Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(texte)) as HTMLButtonElement;

describe('mise en place du code d application', () => {
  it('va dans l ordre : installer, scanner, codes ; le back-office ne s ouvre qu apres les codes notes', async () => {
    const { c, el, auth, rendre } = await monter(MiseEnPlaceCodeApplicationComponent);
    expect(el.textContent).toContain('Google Authenticator');
    expect(el.textContent).toContain('Microsoft Authenticator');
    expect(el.textContent).toContain('CODE_APP.SANS_COMPTE');

    bouton(el, 'CODE_APP.INSTALLE').click();
    await rendre();
    await vi.waitFor(() => expect(c.etape()).toBe('scanner'));
    await rendre();
    expect(auth.preparerCodeApplication).toHaveBeenCalledTimes(1);

    // Qui ne peut pas scanner lit la cle en texte.
    const lien = bouton(el, 'CODE_APP.PAS_DE_SCAN');
    if (lien) { lien.click(); await rendre(); }
    expect(el.querySelector('.bb-code-app__cle code')?.textContent).toBe('JBSW Y3DP EHPK 3PXP');

    c.code.set('123456');
    await rendre();
    bouton(el, 'CODE_APP.VERIFIER').click();
    await rendre();
    expect(auth.activerCodeApplication).toHaveBeenCalledWith('123456');
    expect(el.querySelectorAll('.bb-code-app__codes li')).toHaveLength(10);
    // La cle ne reste pas a l'ecran une fois le code en place.
    expect(c.cle()).toBe('');

    const terminer = bouton(el, 'CODE_APP.TERMINER');
    expect(terminer.disabled).toBe(true);
    (el.querySelector('.bb-code-app__case input') as HTMLInputElement).click();
    await rendre();
    expect(terminer.disabled).toBe(false);
    terminer.click();
    expect(auth.terminerMiseEnPlaceCodeApplication).toHaveBeenCalledTimes(1);
  });

  it('un code faux : on reste a l etape, avec le message du serveur', async () => {
    const auth = maquetteAuth();
    auth.activerCodeApplication.mockReturnValueOnce(throwError(() => ({ error: { error: 'Code incorrect.' } })));
    const { c, el, rendre } = await monter(MiseEnPlaceCodeApplicationComponent, auth);
    c.preparer();
    await vi.waitFor(() => expect(c.etape()).toBe('scanner'));
    c.code.set('000000');
    c.verifier();
    await rendre();
    expect(c.etape()).toBe('scanner');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Code incorrect.');
    expect(c.code()).toBe('');
  });

  it('se deconnecter reste possible a chaque etape', async () => {
    const { el, auth } = await monter(MiseEnPlaceCodeApplicationComponent);
    bouton(el, 'COMMON.LOGOUT').click();
    expect(auth.logout).toHaveBeenCalled();
  });
});

describe('onglet « Code d application » du profil', () => {
  it('dit l etat et le nombre de codes de secours', async () => {
    const { el } = await monter(CodeApplicationProfilComponent);
    expect(el.textContent).toContain('CODE_APP.PROFIL_ACTIF');
    expect(el.textContent).toContain('CODE_APP.PROFIL_RESTANTS 7');
    expect(el.querySelector('.bb-code-app__ligne--attention')).toBeNull();
  });

  it('previent quand il en reste peu', async () => {
    const auth = maquetteAuth();
    auth.etatCodeApplication.mockReturnValue(of({ actif: true, activeLe: null, codesSecoursRestants: 2 }));
    const { el } = await monter(CodeApplicationProfilComponent, auth);
    expect(el.querySelector('.bb-code-app__ligne--attention')?.textContent).toContain('CODE_APP.PROFIL_PEU');
  });

  it('de nouveaux codes contre le code de l application, montres une fois', async () => {
    const { c, el, auth, rendre } = await monter(CodeApplicationProfilComponent);
    bouton(el, 'CODE_APP.REGENERER').click();
    await rendre();
    c.code.set('654321');
    await rendre();
    bouton(el, 'CODE_APP.REGENERER').click();
    await rendre();
    expect(auth.regenererCodesSecours).toHaveBeenCalledWith('654321');
    expect(el.querySelectorAll('.bb-code-app__codes li')).toHaveLength(10);
    expect(el.textContent).toContain('CODE_APP.PROFIL_RESTANTS 10');
  });
});
