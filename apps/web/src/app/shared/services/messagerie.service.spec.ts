// Le service de la messagerie (lot 5, 2026-12-05) : ce qui se passe a
// l'arrivee d'un message, ou que l'on soit dans l'espace.
//
// Ce que ce fichier tient :
//   - un message arrive : la pastille se recharge, et un avis s'affiche ;
//   - pas d'avis pour la conversation ouverte a l'ecran ;
//   - toucher l'avis mene a la conversation ;
//   - le son se coupe, et le reglage est garde sur l'appareil.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { MessageInterneEvent } from '@baobaoheath/shared-types';

import { MessagerieService } from './messagerie.service';
import { I18nService } from './i18n.service';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { SocketService } from '../../core/services/socket.service';

const ARRIVEE: MessageInterneEvent = {
  id: 'm-1', idConversation: 'c-1', contenu: 'Bonjour', envoyeLe: '2026-12-05T09:00:00Z', deMoi: false,
  supprime: false, mentions: [], expediteur: { id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, role: 'CAISSIER' },
  lien: '/hopital/messagerie?c=c-1', mentionne: false,
};

function monter() {
  localStorage.removeItem('bb-messagerie-son');
  const messages = new Subject<MessageInterneEvent>();
  const tap = new Subject<void>();
  const api = { get: vi.fn(() => of({ success: true, data: { total: 3 } })), post: vi.fn(), delete: vi.fn() };
  const toastr = { info: vi.fn((..._args: unknown[]) => ({ onTap: tap.asObservable() })), error: vi.fn() };
  const router = { navigateByUrl: vi.fn(() => Promise.resolve(true)) };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: ApiService, useValue: api },
      { provide: AuthService, useValue: { currentUser: signal({ id: 'u-moi', role: 'AGENT_ACCUEIL' }) } },
      { provide: SocketService, useValue: { on: vi.fn(() => messages.asObservable()), emit: vi.fn() } },
      { provide: ToastrService, useValue: toastr },
      { provide: Router, useValue: router },
      { provide: I18nService, useValue: { t: (cle: string, p?: Record<string, string>) => (p?.['nom'] ? `${cle}:${p['nom']}` : cle) } },
    ],
  });
  const service = TestBed.inject(MessagerieService);
  vi.spyOn(service, 'jouerSon').mockImplementation(() => undefined);
  service.suivreNonLus();
  return { service, messages, tap, toastr, router };
}

describe('la messagerie, a l arrivee d un message', () => {
  it('la pastille se recharge, le son joue, et un avis dit qui ecrit', () => {
    const { service, messages, toastr } = monter();
    messages.next(ARRIVEE);
    expect(service.nonLus()).toBe(3);
    expect(service.jouerSon).toHaveBeenCalledWith(false);
    expect(toastr.info).toHaveBeenCalledWith('MESSAGERIE.AVIS_OUVRIR', 'MESSAGERIE.AVIS_MESSAGE:Awa Bah', expect.anything());
  });

  it('une mention le dit, avec son propre son', () => {
    const { service, messages, toastr } = monter();
    messages.next({ ...ARRIVEE, mentionne: true });
    expect(service.jouerSon).toHaveBeenCalledWith(true);
    expect(toastr.info.mock.calls[0]![1]).toBe('MESSAGERIE.AVIS_MENTION:Awa Bah');
  });

  it('pas d avis pour la conversation ouverte a l ecran', () => {
    const { service, messages, toastr } = monter();
    service.conversationOuverte.set('c-1');
    messages.next(ARRIVEE);
    expect(toastr.info).not.toHaveBeenCalled();
  });

  it('toucher l avis mene a la conversation', () => {
    const { messages, tap, router } = monter();
    messages.next(ARRIVEE);
    tap.next();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/hopital/messagerie?c=c-1');
  });

  it('le son coupe se tait, et le reglage reste sur l appareil', () => {
    const { service, messages } = monter();
    service.basculerSon();
    expect(localStorage.getItem('bb-messagerie-son')).toBe('0');
    messages.next(ARRIVEE);
    expect(service.jouerSon).not.toHaveBeenCalled();
  });
});
