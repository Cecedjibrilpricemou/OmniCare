// Ce que la structure recoit par courriel (lot B des parametres, 2026-12-15).
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { NotificationsStructureDto, NotificationsStructureView } from '@baobaoheath/shared-types';

import { NotificationsStructureComponent } from './notifications-structure.component';
import { NotificationsStructureService } from '../../services/notifications-structure.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const PHARMACIE: NotificationsStructureView = {
  evenements: ['messagesPublic', 'ecartsCaisse', 'resumeStock'],
  valeurs: { messagesPublic: true, demandesRendezVous: false, ecartsCaisse: false, resumeStock: false },
  destinataires: ['officine@exemple.gn'],
  versContact: true,
};

function monter(vue: NotificationsStructureView | null) {
  const service = {
    lire: vi.fn(() => (vue ? of({ success: true, data: vue }) : throwError(() => ({ status: 403 })))),
    modifier: vi.fn((dto: NotificationsStructureDto) =>
      of({ success: true, data: { ...vue!, valeurs: { ...vue!.valeurs, ...dto } } })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [NotificationsStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: NotificationsStructureService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(NotificationsStructureComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

describe('les avis par courriel de la structure', () => {
  it('ne propose que ce qui concerne la structure, et dit ou partent les courriels', () => {
    const { el } = monter(PHARMACIE);
    expect([...el.querySelectorAll('[data-avis]')].map((n) => n.getAttribute('data-avis')))
      .toEqual(['messagesPublic', 'ecartsCaisse', 'resumeStock']);
    expect(el.querySelector('[data-avis="messagesPublic"] input')).toHaveProperty('checked', true);
    expect(el.querySelector('[data-avis="resumeStock"] input')).toHaveProperty('checked', false);
    expect(el.querySelector('[data-role="adresse"]')?.textContent).toContain('officine@exemple.gn');
    expect(el.textContent).toContain('PARAMETRES.NOTIFS.VERS_CONTACT');
    expect(el.textContent).toContain('PARAMETRES.NOTIFS.PAR_COURRIEL');
  });

  it('rien de change : le bouton reste grise ; une case cochee : il enregistre tout ce qui est propose', () => {
    const { c, fixture, el, service, toastr } = monter(PHARMACIE);
    const bouton = () => el.querySelector('[data-action="enregistrer-notifications"]') as HTMLButtonElement;
    expect(bouton().disabled).toBe(true);

    const caseStock = el.querySelector('[data-avis="resumeStock"] input') as HTMLInputElement;
    caseStock.checked = true;
    caseStock.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(bouton().disabled).toBe(false);

    c.enregistrer();
    expect(service.modifier).toHaveBeenCalledWith({ messagesPublic: true, ecartsCaisse: false, resumeStock: true });
    expect(toastr.success).toHaveBeenCalledWith('PARAMETRES.NOTIFS.ENREGISTRES');
    expect(c.change()).toBe(false);
  });

  it('sans adresse de contact : les responsables ; sans aucune adresse : il le dit', () => {
    let { el } = monter({ ...PHARMACIE, versContact: false, destinataires: ['titulaire@exemple.gn'] });
    expect(el.textContent).toContain('PARAMETRES.NOTIFS.VERS_RESPONSABLES');
    ({ el } = monter({ ...PHARMACIE, versContact: false, destinataires: [] }));
    expect(el.querySelector('[data-role="aucune-adresse"]')).not.toBeNull();
  });

  it('un compte qui n est pas responsable : l API refuse, la page le dit', () => {
    const { el } = monter(null);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('COMMON.ERROR_GENERIC');
    expect(el.querySelector('[data-avis]')).toBeNull();
  });
});
