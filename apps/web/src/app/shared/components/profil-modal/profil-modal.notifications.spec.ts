// P9 : la section « Mes notifications » de la fenetre « Mon profil », commune
// a tous les comptes.
//
// Ce que ce fichier tient :
//   - les choix ne sont lus qu'a l'ouverture de la section ;
//   - l'application est toujours active, et la section dit ce qui part
//     toujours ;
//   - enregistrer envoie SMS, courriel et langue, et passe l'ecran dans la
//     langue choisie ;
//   - sans adresse, l'interrupteur du courriel est inactif et son choix n'est
//     pas envoye.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { vi } from 'vitest';
import type { PreferencesNotificationView } from '@baobaoheath/shared-types';

import { ProfilModalComponent } from './profil-modal.component';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
  setLang = vi.fn();
}

const PREFS: PreferencesNotificationView = {
  sms: true, email: true, langue: 'fr', telephoneMasque: '•••••••10', emailMasque: 'a•••@exemple.gn',
};

function monter(prefs: PreferencesNotificationView = PREFS) {
  const auth = {
    currentUser: signal({ id: 'u1', prenom: 'Awa', nom: 'Diallo', telephone: '620100010', email: 'awa@exemple.gn', role: 'MEDECIN' }),
    mesPreferencesNotification: vi.fn(() => of({ success: true, data: prefs })),
    modifierPreferencesNotification: vi.fn((dto: object) => of({ success: true, data: { ...prefs, ...dto } })),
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
  fixture.detectChanges();
  const i18n = TestBed.inject(I18nService) as unknown as I18nMaquette;
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, auth, i18n };
}

describe('mon profil : mes notifications', () => {
  it("ne lit les choix qu'a l'ouverture de la section", async () => {
    const { c, el, fixture, auth } = monter();
    expect(auth.mesPreferencesNotification).not.toHaveBeenCalled();
    c.setTab('notifications');
    await fixture.whenStable();
    expect(auth.mesPreferencesNotification).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.bb-profil-modal__title')!.textContent).toContain('PROFIL_MODAL.TAB_NOTIFICATIONS');
    c.setTab('profil');
    c.setTab('notifications');
    expect(auth.mesPreferencesNotification).toHaveBeenCalledTimes(1);
  });

  it("montre l'application toujours active, les destinations masquees, et ce qui part toujours", async () => {
    const { c, el, fixture } = monter();
    c.setTab('notifications');
    await fixture.whenStable();
    const canaux = el.querySelectorAll('.bb-profil-modal__canal');
    expect(canaux).toHaveLength(3);
    expect(canaux[0]!.textContent).toContain('PROFIL_MODAL.NOTIF_TOUJOURS');
    expect(canaux[0]!.querySelector('mat-slide-toggle')).toBeNull();
    expect(el.querySelector('.bb-profil-modal__note')!.textContent).toContain('PROFIL_MODAL.NOTIF_OBLIGATOIRES');
    // Le SMS en repli d'un message important non lu est annonce sous le canal SMS.
    expect(canaux[1]!.querySelector('.pref-sms-repli')!.textContent).toContain('PROFIL_MODAL.NOTIF_SMS_REPLI');
  });

  it("enregistre SMS, courriel et langue, et passe l'ecran dans la langue choisie", async () => {
    const { c, fixture, auth, i18n } = monter();
    c.setTab('notifications');
    await fixture.whenStable();
    c.prefSms.set(false);
    c.prefLangue.set('en');
    c.savePreferences();
    expect(auth.modifierPreferencesNotification).toHaveBeenCalledWith({ sms: false, email: true, langue: 'en' });
    expect(i18n.setLang).toHaveBeenCalledWith('en');
    expect(c.successMsg()).toBe('PROFIL_MODAL.NOTIF_SAVED');
    expect(c.prefs()!.sms).toBe(false);
  });

  it("sans adresse e-mail, l'interrupteur est inactif et le choix n'est pas envoye", async () => {
    const { c, el, fixture, auth } = monter({ ...PREFS, emailMasque: null });
    c.setTab('notifications');
    await fixture.whenStable();
    const bouton = el.querySelector('.pref-email button') as HTMLButtonElement;
    expect(bouton.disabled).toBe(true);
    expect(el.textContent).toContain('PROFIL_MODAL.NOTIF_SANS_EMAIL');
    c.savePreferences();
    expect(auth.modifierPreferencesNotification).toHaveBeenCalledWith({ sms: true, langue: 'fr' });
  });
});
