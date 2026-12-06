// Securite S1c : l'onglet « Appareils » de la fenetre « Mon profil ».
//
// Ce que ce fichier tient :
//   - les sessions ne sont lues qu'a l'ouverture de l'onglet ;
//   - pendant un changement de mot de passe force, l'onglet n'est pas offert.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { ProfilModalComponent } from './profil-modal.component';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
  setLang = vi.fn();
}

function monter(forcer = false) {
  const auth = {
    currentUser: signal({ id: 'u1', prenom: 'Awa', nom: 'Diallo', telephone: '620100010', email: null, role: 'PATIENT' }),
    mesSessions: vi.fn(() => of([])),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [ProfilModalComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AuthService, useValue: auth },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(ProfilModalComponent);
  fixture.componentRef.setInput('forcerChangement', forcer);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, auth };
}

describe('mon profil : onglet des appareils', () => {
  it("ne lit les sessions qu'a l'ouverture de l'onglet", async () => {
    const { c, el, fixture, auth } = monter();
    expect(auth.mesSessions).not.toHaveBeenCalled();
    const onglet = Array.from(el.querySelectorAll('.bb-profil-modal__nav-item'))
      .find((b) => b.textContent?.includes('PROFIL_MODAL.TAB_APPAREILS')) as HTMLButtonElement;
    expect(onglet).toBeTruthy();
    onglet.click();
    await fixture.whenStable();
    expect(c.activeTab()).toBe('appareils');
    expect(auth.mesSessions).toHaveBeenCalledTimes(1);
    expect(el.querySelector('app-appareils-connectes')).not.toBeNull();
    expect(el.querySelector('.bb-profil-modal__title')?.textContent).toContain('PROFIL_MODAL.TAB_APPAREILS');
  });

  it('pendant un changement force, l onglet n est pas offert', async () => {
    const { el, fixture } = monter(true);
    await fixture.whenStable();
    expect(el.querySelector('.bb-profil-modal__nav')).toBeNull();
    expect(el.querySelector('app-appareils-connectes')).toBeNull();
  });
});
