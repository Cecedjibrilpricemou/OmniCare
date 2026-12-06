// Lot M7 (2026-12-06) : la fenetre d'appel.
//
// Ce que ce fichier tient :
//   - rien a l'ecran sans appel ; elle ecoute les appels des sa creation ;
//   - un appel entrant : qui appelle, « Refuser » et « Decrocher » ;
//   - un appel qui part : « Ca sonne... » et « Raccrocher » ;
//   - en cours : le chrono, le micro, la camera en video, « Raccrocher » ;
//   - fermee (deconnexion) : l'appel s'arrete.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { AppelComponent } from './appel.component';
import { AppelService, type AppelActif } from '../../services/appel.service';
import { I18nService } from '../../services/i18n.service';

const video = (avecImage: boolean) => ({ getVideoTracks: () => (avecImage ? [{}] : []), getTracks: () => [] });

function monter(appel: AppelActif | null, o: { local?: boolean; distant?: boolean } = {}) {
  const service = {
    appel: signal(appel),
    fluxLocal: signal(o.local ? video(true) : null),
    fluxDistant: signal(o.distant ? video(true) : null),
    microCoupe: signal(false),
    cameraCoupee: signal(false),
    secondes: signal(65),
    ecouter: vi.fn(),
    decrocher: vi.fn(),
    refuser: vi.fn(),
    raccrocher: vi.fn(),
    basculerMicro: vi.fn(),
    basculerCamera: vi.fn(),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AppelComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AppelService, useValue: service },
      { provide: I18nService, useValue: { t: (cle: string) => cle, lang: signal('fr') } },
    ],
  });
  const fixture = TestBed.createComponent(AppelComponent);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, service };
}

const base = (o: Partial<AppelActif>): AppelActif => ({
  idAppel: 'a-1', idConversation: 'c-1', sens: 'entrant', video: false,
  autre: { prenom: 'Awa', nom: 'Bah', photoUrl: null }, etat: 'sonne', ...o,
});

describe('la fenetre d appel', () => {
  it('rien sans appel ; elle ecoute des sa creation', () => {
    const { el, service } = monter(null);
    expect(service.ecouter).toHaveBeenCalled();
    expect(el.querySelector('[data-role="appel"]')).toBeNull();
  });

  it('un appel entrant : qui appelle, refuser, decrocher', () => {
    const { el, service } = monter(base({ video: true }));
    expect(el.querySelector('[data-role="nom"]')?.textContent?.trim()).toBe('Awa Bah');
    expect(el.querySelector('[data-role="etat"]')?.textContent?.trim()).toBe('MESSAGERIE.APPEL.ENTRANT_VIDEO');
    el.querySelector<HTMLButtonElement>('[data-action="decrocher"]')!.click();
    expect(service.decrocher).toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('[data-action="refuser"]')!.click();
    expect(service.refuser).toHaveBeenCalled();
    expect(el.querySelector('[data-action="raccrocher"]')).toBeNull();
  });

  it('un appel qui part : ca sonne, et on peut renoncer', () => {
    const { el, service } = monter(base({ sens: 'sortant' }));
    expect(el.querySelector('[data-role="etat"]')?.textContent?.trim()).toBe('MESSAGERIE.APPEL.SONNE');
    expect(el.querySelector('[data-action="decrocher"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-action="raccrocher"]')!.click();
    expect(service.raccrocher).toHaveBeenCalled();
  });

  it('en cours, en video : le chrono, les deux images, micro et camera', () => {
    const { el, service } = monter(base({ sens: 'sortant', video: true, etat: 'en_cours' }), { local: true, distant: true });
    expect(el.querySelector('[data-role="etat"]')?.textContent?.trim()).toBe('1:05');
    expect(el.querySelector('[data-role="image-distante"]')).not.toBeNull();
    expect(el.querySelector('[data-role="image-locale"]')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('[data-action="micro"]')!.click();
    el.querySelector<HTMLButtonElement>('[data-action="camera"]')!.click();
    expect(service.basculerMicro).toHaveBeenCalled();
    expect(service.basculerCamera).toHaveBeenCalled();
  });

  it('en cours, en audio : pas de bouton camera ni d image', () => {
    const { el } = monter(base({ etat: 'en_cours' }));
    expect(el.querySelector('[data-action="camera"]')).toBeNull();
    expect(el.querySelector('[data-role="image-distante"]')).toBeNull();
    expect(el.querySelector('[data-action="micro"]')).not.toBeNull();
  });

  it('fermee a la deconnexion : l appel s arrete', () => {
    const { fixture, service } = monter(base({ etat: 'en_cours' }));
    fixture.destroy();
    expect(service.raccrocher).toHaveBeenCalled();
  });
});
