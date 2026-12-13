// La socket suit la session ET le compte (2026-12-13).
//
// Ce que ce fichier tient :
//   - connectee quand on est connecte, fermee sinon ;
//   - un autre compte dans le meme onglet : fermee puis rouverte, pour que le
//     serveur lise le nouveau compte (sinon un appel partait au nom de
//     l'ancien : « Conversation introuvable ») ;
//   - le meme compte mis a jour (son profil) : rien ne bouge.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { SocketService } from './socket.service';
import { AuthService } from './auth.service';

/** La vraie socket, ses deux gestes remplaces : rien ne part sur le reseau. */
const faux = { socket: { connect: vi.fn(), disconnect: vi.fn() } };

const compte = (id: string, prenom = 'Awa') => ({ id, prenom, nom: 'Bah', telephone: '620000000', role: 'ADMIN_STRUCTURE' });

function monter(depart: ReturnType<typeof compte> | null) {
  const currentUser = signal<ReturnType<typeof compte> | null>(depart);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), { provide: AuthService, useValue: { currentUser } }],
  });
  const service = TestBed.inject(SocketService);
  // L'effect ne tourne qu'au tick : on remplace les gestes avant.
  const socket = (service as unknown as { socket: { connect: () => unknown; disconnect: () => unknown } }).socket;
  faux.socket.connect = vi.spyOn(socket, 'connect').mockImplementation(() => socket) as never;
  faux.socket.disconnect = vi.spyOn(socket, 'disconnect').mockImplementation(() => socket) as never;
  TestBed.tick();
  return currentUser;
}

beforeEach(() => vi.clearAllMocks());

describe('la socket suit la session et le compte', () => {
  it('connectee quand on est connecte, fermee a la deconnexion', () => {
    const utilisateur = monter(compte('u-1'));
    expect(faux.socket.connect).toHaveBeenCalledTimes(1);
    utilisateur.set(null);
    TestBed.tick();
    expect(faux.socket.disconnect).toHaveBeenCalledTimes(1);
  });

  it('un autre compte : fermee puis rouverte', () => {
    const utilisateur = monter(compte('u-1'));
    utilisateur.set(compte('u-2', 'Hinata'));
    TestBed.tick();
    expect(faux.socket.disconnect).toHaveBeenCalledTimes(1);
    expect(faux.socket.connect).toHaveBeenCalledTimes(2);
    expect(faux.socket.disconnect.mock.invocationCallOrder[0]).toBeLessThan(faux.socket.connect.mock.invocationCallOrder[1]!);
  });

  it('le meme compte, profil mis a jour : rien ne bouge', () => {
    const utilisateur = monter(compte('u-1'));
    utilisateur.set(compte('u-1', 'Awa Mariam'));
    TestBed.tick();
    expect(faux.socket.connect).toHaveBeenCalledTimes(1);
    expect(faux.socket.disconnect).not.toHaveBeenCalled();
  });

  it('pas connecte au depart : rien ne s ouvre', () => {
    monter(null);
    expect(faux.socket.connect).not.toHaveBeenCalled();
  });
});
