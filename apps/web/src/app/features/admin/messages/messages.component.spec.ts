// La boite des messages de contact, cote super admin.
//
// Ce que ce fichier tient :
//   - ouvrir un message non lu le marque lu, et le compteur baisse ;
//   - rouvrir un message lu ne rappelle pas le serveur ;
//   - le texte du visiteur s'affiche en texte brut, jamais en HTML ;
//   - repondre ouvre la messagerie de l'operateur, sujet repris ;
//   - archiver range le message et relit la liste.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { MessageContactView } from '@baobaoheath/shared-types';

import { MessagesContactComponent } from './messages.component';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const msg = (o: Partial<MessageContactView> = {}): MessageContactView => ({
  id: 'mc-1', nom: 'Mamadou Diallo', email: 'm.diallo@exemple.gn', sujet: 'Intégration de clinique',
  message: 'Bonjour,\nnous voulons rejoindre la plateforme.', luLe: null, archiveLe: null,
  creeLe: '2026-11-22T10:00:00.000Z', ...o,
});

function monter(messages: MessageContactView[]) {
  const service = {
    messagesContact: vi.fn(() => of({ success: true, data: { messages, meta: { total: messages.length, page: 1, limit: 30, totalPages: 1 }, nonLus: 2 } })),
    lireMessageContact: vi.fn(() => of({ success: true, data: msg({ luLe: '2026-11-22T10:05:00.000Z' }) })),
    modifierMessageContact: vi.fn(() => of({ success: true, data: msg() })),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [MessagesContactComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      { provide: AdminService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(MessagesContactComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service, toastr };
}

describe('les messages de contact', () => {
  it("s'ouvre sur tout ce qui n'est pas archive, avec le nombre de non lus", () => {
    const { el, service } = monter([msg()]);
    expect(service.messagesContact).toHaveBeenCalledWith('TOUS', 1);
    expect(el.querySelector('.msg-filtre__nombre')!.textContent).toContain('2');
    expect(el.querySelector('.msg-item--non-lu')).not.toBeNull();
  });

  it('ouvrir un message non lu le marque lu, et le compteur baisse', async () => {
    const { el, fixture, c, service } = monter([msg()]);
    (el.querySelector('.msg-item') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(service.lireMessageContact).toHaveBeenCalledWith('mc-1');
    expect(c.nonLus()).toBe(1);
    expect(el.querySelector('.msg-item--non-lu')).toBeNull();
    expect(el.querySelector('.msg-detail__corps')!.textContent).toContain('nous voulons rejoindre la plateforme.');
  });

  it('rouvrir un message deja lu ne rappelle pas le serveur', () => {
    const { c, service } = monter([msg({ luLe: '2026-11-22T10:05:00.000Z' })]);
    c.ouvrir(c.messages()[0]!);
    expect(service.lireMessageContact).not.toHaveBeenCalled();
  });

  it("le texte du visiteur s'affiche en texte brut, jamais en HTML", async () => {
    const { el, fixture, c } = monter([msg({ luLe: '2026-11-22T10:05:00.000Z', message: '<img src=x onerror=alert(1)><b>gras</b>' })]);
    c.ouvrir(c.messages()[0]!);
    await fixture.whenStable();
    const corps = el.querySelector('.msg-detail__corps')!;
    expect(corps.querySelector('img, b')).toBeNull();
    expect(corps.textContent).toContain('<b>gras</b>');
  });

  it("repondre ouvre la messagerie de l'operateur, sujet repris", () => {
    const { c } = monter([msg({ luLe: '2026-11-22T10:05:00.000Z' })]);
    c.ouvrir(c.messages()[0]!);
    expect(c.lienReponse()).toBe('mailto:m.diallo@exemple.gn?subject=' + encodeURIComponent('Re: Intégration de clinique'));
  });

  it('archiver range le message et relit la liste', () => {
    const { c, service, toastr } = monter([msg({ luLe: '2026-11-22T10:05:00.000Z' })]);
    c.ouvrir(c.messages()[0]!);
    c.basculerArchive();
    expect(service.modifierMessageContact).toHaveBeenCalledWith('mc-1', { archive: true });
    expect(toastr.success).toHaveBeenCalledWith('ADMIN.MESSAGES.ARCHIVE_OK');
    expect(c.ouvert()).toBeNull();
    expect(service.messagesContact).toHaveBeenCalledTimes(2);
  });

  it('un filtre relit la liste sur ce filtre', () => {
    const { el, service } = monter([msg()]);
    (el.querySelectorAll('.msg-filtre')[2] as HTMLButtonElement).click();
    expect(service.messagesContact).toHaveBeenLastCalledWith('ARCHIVES', 1);
  });
});
