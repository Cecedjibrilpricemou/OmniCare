// Lot M6b (2026-12-06) : les messages vocaux de la messagerie.
//
// Ce que ce fichier tient :
//   - sans enregistreur dans le navigateur, pas de bouton micro ;
//   - le micro enregistre, le chrono avance, « Envoyer » fait partir le vocal
//     avec sa duree, et le micro s'eteint ;
//   - la corbeille, ou changer de conversation : rien ne part ;
//   - a 5 minutes, le vocal part seul ;
//   - micro refuse, ou vocal de moins d une seconde : un message clair ;
//   - un vocal recu ne se charge qu a l ecoute, puis se joue ;
//   - dans la liste, « Message vocal ».
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ConversationView, FichierMessageView, MessageInterneView } from '@baobaoheath/shared-types';

import { MessagerieComponent } from './messagerie.component';
import { MessagerieService } from '../../services/messagerie.service';
import { I18nService } from '../../services/i18n.service';
import { AuthService } from '../../../core/services/auth.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

/** Un enregistreur de navigateur, sans micro : il rend un morceau a l arret. */
class FauxEnregistreur {
  static isTypeSupported = (t: string) => t === 'audio/webm;codecs=opus';
  static dernier: FauxEnregistreur | null = null;
  state: 'inactive' | 'recording' = 'inactive';
  readonly mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(_flux: unknown, readonly options: { mimeType?: string; audioBitsPerSecond?: number }) {
    this.mimeType = options.mimeType ?? '';
    FauxEnregistreur.dernier = this;
  }
  start = vi.fn(() => { this.state = 'recording'; });
  stop = vi.fn(() => {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['son'], { type: 'audio/webm' }) });
    this.onstop?.();
  });
}

const MAINTENANT = new Date().toISOString();
const AWA = { id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, role: 'CAISSIER' as const, structure: 'Clinique du Fleuve' };
const conversation = (o: Partial<ConversationView> = {}): ConversationView => ({
  id: 'c-1', type: 'DIRECTE', autre: AWA, nomStructure: 'Clinique du Fleuve',
  dernierMessage: { contenu: 'Bonjour', envoyeLe: MAINTENANT, deMoi: false, supprime: false },
  dernierMessageLe: MAINTENANT, nonLus: 0, peutEcrire: true, enLigne: false, jeModere: false, ...o,
});
const vocal = (o: Partial<FichierMessageView> = {}): FichierMessageView => ({
  id: 'f-v', nom: 'message-vocal.webm', type: 'audio/webm', genre: 'VOCAL', taille: 170_000, duree: 42, ...o,
});
const message = (id: string, f: FichierMessageView | null, deMoi = false): MessageInterneView => ({
  id, idConversation: 'c-1', contenu: '', envoyeLe: MAINTENANT, deMoi, supprime: false, mentions: [], fichier: f,
  expediteur: { id: deMoi ? 'u-moi' : 'u-awa', prenom: deMoi ? 'Fanta' : 'Awa', nom: deMoi ? 'Camara' : 'Bah', photoUrl: null, role: 'CAISSIER' },
});

let piste: { stop: ReturnType<typeof vi.fn> };
let getUserMedia: ReturnType<typeof vi.fn>;

function brancherMicro() {
  piste = { stop: vi.fn() };
  getUserMedia = vi.fn(async () => ({ getTracks: () => [piste] }));
  vi.stubGlobal('MediaRecorder', FauxEnregistreur);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
}

function monter(o: { c?: string | null; conversations?: ConversationView[]; messages?: MessageInterneView[] } = {}) {
  const service = {
    suivreNonLus: vi.fn(),
    sonActif: signal(true),
    basculerSon: vi.fn(),
    conversationOuverte: signal<string | null>(null),
    signalerEcriture: vi.fn(),
    arrivees: () => EMPTY,
    etats: () => EMPTY,
    presences: () => EMPTY,
    ecritures: () => EMPTY,
    suppressions: () => EMPTY,
    conversations: vi.fn(() => of({ success: true, data: o.conversations ?? [conversation()] })),
    messages: vi.fn(() => of({ success: true, data: o.messages ?? [] })),
    reperes: vi.fn(() => of({ success: true, data: [] })),
    marquerLu: vi.fn(() => of({})),
    envoyer: vi.fn(),
    envoyerFichier: vi.fn(),
    envoyerVocal: vi.fn((_id: string, _son: Blob, duree: number) => of({ success: true, data: message('m-v', vocal({ id: 'f-n', duree }), true) })),
    fichier: vi.fn(() => of(new Blob(['son']))),
    supprimer: vi.fn(),
    collegues: vi.fn(() => of({ success: true, data: [AWA] })),
    ouvrir: vi.fn(),
  };
  const toastr = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [MessagerieComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: MessagerieService, useValue: service },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(o.c === null ? {} : { c: o.c ?? 'c-1' }) } } },
      { provide: Router, useValue: { navigate: vi.fn(() => Promise.resolve(true)) } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: AuthService, useValue: { currentUser: signal({ id: 'u-moi', role: 'ADMIN_STRUCTURE' }) } },
      { provide: ToastrService, useValue: toastr },
    ],
  });
  const fixture = TestBed.createComponent(MessagerieComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, service, toastr, composant: fixture.componentInstance, rendre: () => fixture.detectChanges() };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  URL.createObjectURL = vi.fn(() => 'blob:vocal');
  URL.revokeObjectURL = vi.fn();
  FauxEnregistreur.dernier = null;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('les messages vocaux', () => {
  it('sans enregistreur dans le navigateur, pas de bouton micro', () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const { el } = monter();
    expect(el.querySelector('[data-action="enregistrer"]')).toBeNull();
    expect(el.querySelector('[data-action="joindre"]')).not.toBeNull();
  });

  it('enregistrer, voir le chrono, envoyer : le vocal part avec sa duree et le micro s eteint', async () => {
    brancherMicro();
    const { el, composant, service, rendre } = monter();
    el.querySelector<HTMLButtonElement>('[data-action="enregistrer"]')!.click();
    await vi.waitFor(() => expect(composant.enregistrement()).toBe('c-1'));
    rendre();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(FauxEnregistreur.dernier!.options).toEqual({ mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 32_000 });
    expect(el.querySelector('[data-role="saisie"]')).toBeNull();
    expect(el.querySelector('[data-role="chrono"]')?.textContent?.trim()).toBe('0:00 / 5:00');

    vi.advanceTimersByTime(42_000);
    rendre();
    expect(el.querySelector('[data-role="chrono"]')?.textContent?.trim()).toBe('0:42 / 5:00');

    el.querySelector<HTMLButtonElement>('[data-action="envoyer-vocal"]')!.click();
    rendre();
    const [id, son, duree] = service.envoyerVocal.mock.calls[0]!;
    expect([id, duree]).toEqual(['c-1', 42]);
    expect((son as Blob).type).toBe('audio/webm');
    expect(piste.stop).toHaveBeenCalled();
    expect(el.querySelector('[data-role="enregistrement"]')).toBeNull();
    expect(el.querySelector('[data-message="m-v"] [data-fichier="VOCAL"]')).not.toBeNull();
  });

  it('la corbeille : rien ne part, le micro s eteint', async () => {
    brancherMicro();
    const { el, composant, service, rendre } = monter();
    await composant.enregistrer();
    vi.advanceTimersByTime(5_000);
    rendre();
    el.querySelector<HTMLButtonElement>('[data-action="annuler-vocal"]')!.click();
    rendre();
    expect(service.envoyerVocal).not.toHaveBeenCalled();
    expect(piste.stop).toHaveBeenCalled();
    expect(el.querySelector('[data-role="saisie"]')).not.toBeNull();
  });

  it('changer de conversation coupe l enregistrement sans l envoyer', async () => {
    brancherMicro();
    const { composant, service } = monter({ conversations: [conversation(), conversation({ id: 'c-2' })] });
    await composant.enregistrer();
    vi.advanceTimersByTime(8_000);
    composant.choisir('c-2');
    expect(composant.enregistrement()).toBeNull();
    expect(service.envoyerVocal).not.toHaveBeenCalled();
    expect(piste.stop).toHaveBeenCalled();
  });

  it('a 5 minutes, le vocal part seul', async () => {
    brancherMicro();
    const { composant, service, toastr } = monter();
    await composant.enregistrer();
    vi.advanceTimersByTime(5 * 60 * 1000 + 500);
    expect(toastr.info).toHaveBeenCalledWith('MESSAGERIE.VOCAL.LIMITE');
    expect(service.envoyerVocal).toHaveBeenCalledWith('c-1', expect.any(Blob), 300);
    expect(composant.enregistrement()).toBeNull();
  });

  it('micro refuse : un message clair, aucun enregistrement', async () => {
    brancherMicro();
    getUserMedia.mockRejectedValue(new DOMException('refus', 'NotAllowedError'));
    const { composant, toastr } = monter();
    await composant.enregistrer();
    expect(toastr.error).toHaveBeenCalledWith('MESSAGERIE.VOCAL.MICRO_REFUSE', 'COMMON.ERROR_TITLE');
    expect(composant.enregistrement()).toBeNull();
  });

  it('moins d une seconde : trop court, rien ne part', async () => {
    brancherMicro();
    const { composant, service, toastr } = monter();
    await composant.enregistrer();
    vi.advanceTimersByTime(300);
    composant.terminerVocal();
    expect(toastr.error).toHaveBeenCalledWith('MESSAGERIE.VOCAL.TROP_COURT', 'COMMON.ERROR_TITLE');
    expect(service.envoyerVocal).not.toHaveBeenCalled();
  });

  it('un vocal recu ne se charge qu a l ecoute, puis se joue', () => {
    const { el, service, rendre } = monter({ messages: [message('m-1', vocal())] });
    rendre();
    expect(service.fichier).not.toHaveBeenCalled();
    const bouton = el.querySelector<HTMLButtonElement>('[data-message="m-1"] [data-action="ecouter-vocal"]')!;
    expect(bouton.textContent).toContain('0:42');
    bouton.click();
    rendre();
    expect(service.fichier).toHaveBeenCalledWith('f-v');
    const lecteur = el.querySelector<HTMLAudioElement>('[data-message="m-1"] audio')!;
    expect(lecteur.getAttribute('src')).toBe('blob:vocal');
    expect(lecteur.autoplay).toBe(true);
  });

  it('dans la liste, « Message vocal »', () => {
    const c = conversation({ dernierMessage: { contenu: '', envoyeLe: MAINTENANT, deMoi: false, supprime: false, fichier: 'VOCAL' } });
    const { el } = monter({ c: null, conversations: [c] });
    expect(el.querySelector('[data-conversation="c-1"] [data-role="apercu-fichier"]')?.textContent).toContain('MESSAGERIE.FICHIER.GENRE.VOCAL');
  });
});
