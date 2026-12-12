// Lot M7 (2026-12-06) : les appels, cote navigateur.
//
// Ce que ce fichier tient :
//   - appeler prend le micro (et la camera), lance l'appel, et « ca sonne » ;
//   - absent ou occupe : un avis clair, le micro s'eteint ;
//   - decroche : l'appelant fait son offre, l'appele repond, les chemins
//     reseau arrives trop tot attendent, et « connecte » lance le chrono ;
//   - decrocher dans un onglet fait taire les autres, pas celui-ci ;
//   - refuser, raccrocher (meme pendant l'attente) previennent le serveur
//     et eteignent micro et camera ;
//   - une connexion qui echoue : un avis, et on raccroche ;
//   - couper le micro coupe la piste, sans raccrocher.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { Subject, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ConversationView } from '@baobaoheath/shared-types';

import { AppelService } from './appel.service';
import { I18nService } from './i18n.service';
import { ApiService } from '../../core/services/api.service';
import { SocketService } from '../../core/services/socket.service';
import { AuthService } from '../../core/services/auth.service';

class FausseConnexion {
  static derniere: FausseConnexion | null = null;
  connectionState = 'new';
  remoteDescription: unknown = null;
  onicecandidate: ((e: { candidate: { toJSON(): object } | null }) => void) | null = null;
  ontrack: ((e: { streams: unknown[]; track: unknown }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  constructor(readonly config: { iceServers: unknown[] }) { FausseConnexion.derniere = this; }
  addTrack = vi.fn();
  createOffer = vi.fn(async () => ({ type: 'offer', sdp: 'sdp-offre' }));
  createAnswer = vi.fn(async () => ({ type: 'answer', sdp: 'sdp-reponse' }));
  setLocalDescription = vi.fn(async () => undefined);
  setRemoteDescription = vi.fn(async (d: unknown) => { this.remoteDescription = d; });
  addIceCandidate = vi.fn(async () => undefined);
  close = vi.fn();
  passerA(etat: string) { this.connectionState = etat; this.onconnectionstatechange?.(); }
}

const piste = (kind: 'audio' | 'video') => ({ kind, enabled: true, stop: vi.fn() });
function flux(video: boolean) {
  const pistes = [piste('audio'), ...(video ? [piste('video')] : [])];
  return {
    pistes,
    getTracks: () => pistes,
    getAudioTracks: () => pistes.filter((p) => p.kind === 'audio'),
    getVideoTracks: () => pistes.filter((p) => p.kind === 'video'),
  };
}

const AWA: ConversationView = {
  id: 'c-1', type: 'DIRECTE', nomStructure: 'Clinique du Fleuve', dernierMessage: null, dernierMessageLe: new Date().toISOString(),
  nonLus: 0, peutEcrire: true, enLigne: true, jeModere: false,
  autre: { id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, role: 'CAISSIER', structure: 'Clinique du Fleuve' },
};
const SERVEURS = [{ urls: ['stun:turn.exemple.org:3478'] }];

let role = 'MEDECIN';
function monter() {
  const sujets: Record<string, Subject<unknown>> = {};
  const sujet = (ev: string) => (sujets[ev] ??= new Subject<unknown>());
  const socket = {
    on: vi.fn((ev: string) => sujet(ev).asObservable()),
    emit: vi.fn(),
    emitAvecAccuse: vi.fn(async (ev: string): Promise<unknown> => (ev === 'appel:lancer' ? { ok: true, idAppel: 'a-1' } : { ok: true })),
  };
  const toastr = { info: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: SocketService, useValue: socket },
      { provide: ApiService, useValue: { get: vi.fn(() => of({ success: true, data: { iceServers: SERVEURS } })) } },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useValue: { t: (cle: string) => cle, lang: () => 'fr' } },
      { provide: AuthService, useValue: { userRole: () => role } },
    ],
  });
  const service = TestBed.inject(AppelService);
  service.ecouter();
  return { service, socket, toastr, pousser: (ev: string, x: unknown) => sujet(ev).next(x) };
}

let medias: ReturnType<typeof flux>;
let getUserMedia: ReturnType<typeof vi.fn>;

beforeEach(() => {
  FausseConnexion.derniere = null;
  medias = flux(true);
  getUserMedia = vi.fn(async (c: { video: unknown }) => (c.video ? medias : (medias = flux(false))));
  vi.stubGlobal('RTCPeerConnection', FausseConnexion);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
});
afterEach(() => vi.unstubAllGlobals());

describe('appeler', () => {
  it('prend micro et camera, lance l appel, et ca sonne', async () => {
    const { service, socket } = monter();
    await service.appeler(AWA, true);
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: expect.any(Object), video: expect.any(Object) }));
    expect(socket.emitAvecAccuse).toHaveBeenCalledWith('appel:lancer', { idConversation: 'c-1', video: true });
    expect(service.appel()).toEqual(expect.objectContaining({ idAppel: 'a-1', sens: 'sortant', etat: 'sonne', video: true }));
    expect(service.fluxLocal()).toBe(medias);
  });

  it('l autre n a pas la plateforme ouverte : un avis, et le micro s eteint', async () => {
    const { service, socket, toastr } = monter();
    socket.emitAvecAccuse.mockResolvedValue({ ok: false, raison: 'absent', message: '...' });
    await service.appeler(AWA, false);
    expect(toastr.info).toHaveBeenCalledWith('MESSAGERIE.APPEL.ABSENT');
    expect(service.appel()).toBeNull();
    expect(medias.pistes.every((p) => p.stop.mock.calls.length > 0)).toBe(true);
  });

  it('sans camera, l appel video se fait sans image', async () => {
    const { service, socket, toastr } = monter();
    getUserMedia.mockImplementationOnce(async () => { throw new DOMException('non', 'NotFoundError'); });
    await service.appeler(AWA, true);
    expect(toastr.warning).toHaveBeenCalledWith('MESSAGERIE.APPEL.SANS_CAMERA');
    expect(socket.emitAvecAccuse).toHaveBeenCalledWith('appel:lancer', { idConversation: 'c-1', video: false });
  });

  it('micro refuse : rien ne part', async () => {
    const { service, socket, toastr } = monter();
    getUserMedia.mockRejectedValue(new DOMException('non', 'NotAllowedError'));
    await service.appeler(AWA, false);
    expect(toastr.error).toHaveBeenCalledWith('MESSAGERIE.APPEL.MICRO_REFUSE', 'COMMON.ERROR_TITLE');
    expect(socket.emitAvecAccuse).not.toHaveBeenCalled();
    expect(service.appel()).toBeNull();
  });

  it('raccrocher pendant que l appel part : le serveur est prevenu des que l appel existe', async () => {
    const { service, socket } = monter();
    let accuser!: (r: unknown) => void;
    socket.emitAvecAccuse.mockImplementation(() => new Promise((r) => { accuser = r; }));
    const enCours = service.appeler(AWA, false);
    await vi.waitFor(() => expect(socket.emitAvecAccuse).toHaveBeenCalled());
    service.raccrocher();
    accuser({ ok: true, idAppel: 'a-9' });
    await enCours;
    expect(socket.emit).toHaveBeenCalledWith('appel:raccrocher', { idAppel: 'a-9' });
    expect(service.appel()).toBeNull();
  });

  it('decroche : offre, reponse, chemins reseau, puis le chrono', async () => {
    const { service, socket, pousser } = monter();
    await service.appeler(AWA, true);
    pousser('appel:accepte', { idAppel: 'a-1' });
    await vi.waitFor(() => expect(socket.emit).toHaveBeenCalledWith('appel:signal', { idAppel: 'a-1', donnees: { type: 'offre', sdp: 'sdp-offre' } }));
    const pc = FausseConnexion.derniere!;
    expect(pc.config).toEqual({ iceServers: SERVEURS });
    expect(pc.addTrack).toHaveBeenCalledTimes(2);
    expect(service.appel()?.etat).toBe('connexion');

    // Un chemin reseau arrive avant la reponse : il attend.
    const candidat = { candidate: 'candidate:1 1 udp 1 192.0.2.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 };
    pousser('appel:signal', { idAppel: 'a-1', donnees: { type: 'ice', candidat } });
    await Promise.resolve();
    expect(pc.addIceCandidate).not.toHaveBeenCalled();
    pousser('appel:signal', { idAppel: 'a-1', donnees: { type: 'reponse', sdp: 'sdp-reponse' } });
    await vi.waitFor(() => expect(pc.addIceCandidate).toHaveBeenCalledWith(candidat));
    expect(pc.setRemoteDescription).toHaveBeenCalledWith({ type: 'answer', sdp: 'sdp-reponse' });

    // Ses propres chemins partent a l'autre.
    pc.onicecandidate!({ candidate: { toJSON: () => candidat } });
    expect(socket.emit).toHaveBeenCalledWith('appel:signal', { idAppel: 'a-1', donnees: { type: 'ice', candidat } });

    vi.useFakeTimers();
    pc.passerA('connected');
    expect(service.appel()?.etat).toBe('en_cours');
    vi.advanceTimersByTime(3_000);
    expect(service.secondes()).toBe(3);
    vi.useRealTimers();
  });

  it('refuse par l autre : un avis, tout s eteint', async () => {
    const { service, toastr, pousser } = monter();
    await service.appeler(AWA, false);
    pousser('appel:fin', { idAppel: 'a-1', raison: 'refuse' });
    expect(toastr.info).toHaveBeenCalledWith('MESSAGERIE.APPEL.FIN.REFUSE');
    expect(service.appel()).toBeNull();
    expect(medias.pistes[0]!.stop).toHaveBeenCalled();
  });
});

describe('recevoir un appel', () => {
  const ENTRANT = { idAppel: 'a-2', idConversation: 'c-1', video: false, appelant: { id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null } };

  it('ca sonne ; decrocher prend le micro, repond, puis repond a l offre', async () => {
    const { service, socket, pousser } = monter();
    pousser('appel:entrant', ENTRANT);
    expect(service.appel()).toEqual(expect.objectContaining({ sens: 'entrant', etat: 'sonne', autre: { prenom: 'Awa', nom: 'Bah', photoUrl: null } }));

    await service.decrocher();
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: false }));
    expect(socket.emitAvecAccuse).toHaveBeenCalledWith('appel:repondre', { idAppel: 'a-2' });
    expect(service.appel()?.etat).toBe('connexion');

    // Les autres onglets se taisent ; celui-ci ignore le signal.
    pousser('appel:fin', { idAppel: 'a-2', raison: 'ailleurs' });
    expect(service.appel()).not.toBeNull();

    pousser('appel:signal', { idAppel: 'a-2', donnees: { type: 'offre', sdp: 'sdp-offre' } });
    await vi.waitFor(() => expect(socket.emit).toHaveBeenCalledWith('appel:signal', { idAppel: 'a-2', donnees: { type: 'reponse', sdp: 'sdp-reponse' } }));
    expect(FausseConnexion.derniere!.setRemoteDescription).toHaveBeenCalledWith({ type: 'offer', sdp: 'sdp-offre' });
  });

  it('decroche dans un autre onglet : celui-ci arrete de sonner', () => {
    const { service, pousser } = monter();
    pousser('appel:entrant', ENTRANT);
    pousser('appel:fin', { idAppel: 'a-2', raison: 'ailleurs' });
    expect(service.appel()).toBeNull();
  });

  it('refuser previent le serveur', () => {
    const { service, socket, pousser } = monter();
    pousser('appel:entrant', ENTRANT);
    service.refuser();
    expect(socket.emit).toHaveBeenCalledWith('appel:refuser', { idAppel: 'a-2' });
    expect(service.appel()).toBeNull();
  });

  it('l appelant a renonce avant qu on decroche : on le dit', async () => {
    const { service, socket, toastr, pousser } = monter();
    socket.emitAvecAccuse.mockResolvedValue({ ok: false });
    pousser('appel:entrant', ENTRANT);
    await service.decrocher();
    expect(toastr.info).toHaveBeenCalledWith('MESSAGERIE.APPEL.FIN.COUPE');
    expect(service.appel()).toBeNull();
  });

  it('pendant l appel : couper le micro, puis raccrocher', async () => {
    const { service, socket, pousser } = monter();
    pousser('appel:entrant', ENTRANT);
    await service.decrocher();
    service.basculerMicro();
    expect(medias.getAudioTracks()[0]!.enabled).toBe(false);
    expect(service.microCoupe()).toBe(true);
    service.raccrocher();
    expect(socket.emit).toHaveBeenCalledWith('appel:raccrocher', { idAppel: 'a-2' });
    expect(FausseConnexion.derniere!.close).toHaveBeenCalled();
    expect(medias.getAudioTracks()[0]!.stop).toHaveBeenCalled();
    expect(service.microCoupe()).toBe(false);
  });

  it('une connexion qui echoue : un avis, et on raccroche', async () => {
    const { service, socket, toastr, pousser } = monter();
    pousser('appel:entrant', ENTRANT);
    await service.decrocher();
    FausseConnexion.derniere!.passerA('failed');
    expect(toastr.error).toHaveBeenCalledWith('MESSAGERIE.APPEL.FIN.ECHEC', 'COMMON.ERROR_TITLE');
    expect(socket.emit).toHaveBeenCalledWith('appel:raccrocher', { idAppel: 'a-2' });
    expect(service.appel()).toBeNull();
  });
});

// Lot T4 (2026-12-12) : l'appel d'une séance en ligne passe par son propre
// événement ; le serveur vérifie qui, quelle séance et quand.
describe('appeler pour une seance en ligne', () => {
  const PATIENT = { prenom: 'Awa', nom: 'Bah', photoUrl: null };
  afterEach(() => { role = 'MEDECIN'; });

  it('lance l appel de la seance, sans conversation', async () => {
    const { service, socket } = monter();
    socket.emitAvecAccuse.mockResolvedValue({ ok: true, idAppel: 'a-9' });
    await service.appelerSeance('rdv-1', PATIENT, true);
    expect(socket.emitAvecAccuse).toHaveBeenCalledWith('appel:seance:lancer', { idRendezVous: 'rdv-1', video: true });
    expect(service.appel()).toEqual(expect.objectContaining({ idAppel: 'a-9', idConversation: null, idRendezVous: 'rdv-1', etat: 'sonne' }));
  });

  it('sans relais TURN : refuse, et on le dit', async () => {
    const { service, socket, toastr } = monter();
    socket.emitAvecAccuse.mockResolvedValue({ ok: false, raison: 'relais', message: '...' });
    await service.appelerSeance('rdv-1', PATIENT, true);
    expect(toastr.error).toHaveBeenCalledWith('TELE_APPEL.SANS_RELAIS', 'COMMON.ERROR_TITLE');
    expect(service.appel()).toBeNull();
  });

  it('l autre partie n est pas connectee : le message dit qui', async () => {
    const { service, socket, toastr } = monter();
    socket.emitAvecAccuse.mockResolvedValue({ ok: false, raison: 'absent', message: '...' });
    await service.appelerSeance('rdv-1', PATIENT, false);
    expect(toastr.info).toHaveBeenCalledWith('TELE_APPEL.PATIENT_ABSENT');
    role = 'PATIENT';
    const p = monter();
    p.socket.emitAvecAccuse.mockResolvedValue({ ok: false, raison: 'absent', message: '...' });
    await p.service.appelerSeance('rdv-1', { prenom: 'Dr Mamadou Diallo', nom: '', photoUrl: null }, false);
    expect(p.toastr.info).toHaveBeenCalledWith('TELE_APPEL.MEDECIN_ABSENT');
  });
});
