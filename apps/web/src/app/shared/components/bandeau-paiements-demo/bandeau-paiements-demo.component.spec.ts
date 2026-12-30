// Le bandeau « Mode demo » (2026-12-30) : visible du super admin tant que les
// paiements sont en mode demo, et seulement alors.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { BandeauPaiementsDemoComponent } from './bandeau-paiements-demo.component';
import { PaiementsDemoService } from '../../services/paiements-demo.service';
import { AdminService } from '../../../core/services/admin.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

function monter(role: string, getParametres: () => unknown) {
  const admin = { getParametres: vi.fn(getParametres) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [BandeauPaiementsDemoComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: AdminService, useValue: admin },
      { provide: AuthService, useValue: { currentUser: signal({ role }) } },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const f = TestBed.createComponent(BandeauPaiementsDemoComponent);
  f.detectChanges();
  return { f, el: f.nativeElement as HTMLElement, admin };
}

const reponse = (modeDemo: boolean) => () => of({ success: true, data: { facturation: { paiementOrangeMoney: true, paiementMomo: true, modeDemo } } });

describe('le bandeau des paiements demo', () => {
  it('s affiche quand le mode demo est allume', () => {
    const { el } = monter('SUPER_ADMIN', reponse(true));
    const bandeau = el.querySelector('[data-test="bandeau-paiements-demo"]');
    expect(bandeau).not.toBeNull();
    expect(bandeau!.getAttribute('role')).toBe('status');
    expect(bandeau!.textContent).toContain('ADMIN.PAIEMENTS_DEMO.BANDEAU');
    expect(bandeau!.querySelector('a')!.getAttribute('href')).toBe('/admin/settings');
  });

  it('ne s affiche pas quand il est eteint, ni si les parametres sont illisibles', () => {
    expect(monter('SUPER_ADMIN', reponse(false)).el.querySelector('[data-test="bandeau-paiements-demo"]')).toBeNull();
    expect(monter('SUPER_ADMIN', () => throwError(() => new Error('403'))).el.querySelector('[data-test="bandeau-paiements-demo"]')).toBeNull();
  });

  it('les autres admins ne lisent pas les parametres : ils n y ont pas acces', () => {
    const { admin } = monter('ADMIN_NATIONAL', reponse(true));
    expect(admin.getParametres).not.toHaveBeenCalled();
  });

  it('suit l interrupteur sans recharger la page', () => {
    const { f, el } = monter('SUPER_ADMIN', reponse(false));
    TestBed.inject(PaiementsDemoService).actif.set(true);
    f.detectChanges();
    expect(el.querySelector('[data-test="bandeau-paiements-demo"]')).not.toBeNull();
  });
});
