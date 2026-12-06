// Lot M7 (2026-12-06) : les appels dans la messagerie.
//
// Ce que ce fichier tient :
//   - la tete d'une conversation a deux propose l'appel audio et video ; pas
//     le fil d'equipe, pas un collegue parti, pas un navigateur sans WebRTC ;
//   - pendant un appel, on n'en lance pas un second ;
//   - le fil garde « Appel video - 3 min », « manque » ou « sans reponse »,
//     sans coches, avec « Rappeler » ;
//   - dans la liste, la trace du dernier appel.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { AppelMessageView, ConversationView, MessageInterneView } from '@baobaoheath/shared-types';

import { MessagerieComponent } from './messagerie.component';
import { MessagerieService } from '../../services/messagerie.service';
import { AppelService } from '../../services/appel.service';
import { I18nService } from '../../services/i18n.service';
import { AuthService } from '../../../core/services/auth.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const MAINTENANT = new Date().toISOString();
const AWA = { id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, role: 'CAISSIER' as const, structure: 'Clinique du Fleuve' };
const conversation = (o: Partial<ConversationView> = {}): ConversationView => ({
  id: 'c-1', type: 'DIRECTE', autre: AWA, nomStructure: 'Clinique du Fleuve',
  dernierMessage: { contenu: 'Bonjour', envoyeLe: MAINTENANT, deMoi: false, supprime: false },
  dernierMessageLe: MAINTENANT, nonLus: 0, peutEcrire: true, enLigne: false, jeModere: false, ...o,
});
const message = (id: string, appel: AppelMessageView, deMoi = false): MessageInterneView => ({
  id, idConversation: 'c-1', contenu: '', envoyeLe: MAINTENANT, deMoi, supprime: false, mentions: [], fichier: null, appel,
  expediteur: { id: deMoi ? 'u-moi' : 'u-awa', prenom: deMoi ? 'Fanta' : 'Awa', nom: deMoi ? 'Camara' : 'Bah', photoUrl: null, role: 'CAISSIER' },
});

function monter(o: { c?: string | null; conversations?: ConversationView[]; messages?: MessageInterneView[]; possible?: boolean } = {}) {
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
    fichier: vi.fn(() => of(new Blob(['octets']))),
    supprimer: vi.fn(),
    collegues: vi.fn(() => of({ success: true, data: [AWA] })),
    ouvrir: vi.fn(),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  const appels = { appel: signal<unknown>(null), possible: o.possible ?? true, appeler: vi.fn() };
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
      { provide: AppelService, useValue: appels },
    ],
  });
  const fixture = TestBed.createComponent(MessagerieComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, service, toastr, appels, rendre: () => fixture.detectChanges() };
}


describe('les appels dans la messagerie', () => {
  it('a deux : appel audio et video', () => {
    const { el, appels } = monter();
    el.querySelector<HTMLButtonElement>('[data-action="appel-video"]')!.click();
    expect(appels.appeler).toHaveBeenCalledWith(expect.objectContaining({ id: 'c-1' }), true);
    el.querySelector<HTMLButtonElement>('[data-action="appel-audio"]')!.click();
    expect(appels.appeler).toHaveBeenCalledWith(expect.objectContaining({ id: 'c-1' }), false);
  });

  it('pas d appel dans le fil d equipe, avec un collegue parti, ou sans WebRTC', () => {
    const equipe = conversation({ id: 'c-e', type: 'EQUIPE', autre: null });
    expect(monter({ c: 'c-e', conversations: [equipe] }).el.querySelector('[data-action="appel-audio"]')).toBeNull();
    expect(monter({ conversations: [conversation({ peutEcrire: false })] }).el.querySelector('[data-action="appel-audio"]')).toBeNull();
    expect(monter({ possible: false }).el.querySelector('[data-action="appel-audio"]')).toBeNull();
  });

  it('pendant un appel, pas un second', () => {
    const { el, appels, rendre } = monter();
    appels.appel.set({ idAppel: 'a-1' });
    rendre();
    expect(el.querySelector<HTMLButtonElement>('[data-action="appel-video"]')!.disabled).toBe(true);
  });

  it('le fil garde la trace : duree, manque, sans reponse ; pas de coches ; rappeler', () => {
    const { el, appels } = monter({ messages: [
      message('m-1', { video: true, issue: 'TERMINE', duree: 185 }, true),
      message('m-2', { video: false, issue: 'MANQUE', duree: null }),
      message('m-3', { video: true, issue: 'MANQUE', duree: null }, true),
    ] });
    const texte = (id: string) => el.querySelector(`[data-message="${id}"] [data-appel]`)?.textContent ?? '';
    expect(texte('m-1')).toContain('MESSAGERIE.APPEL.DUREE_VIDEO');
    expect(texte('m-2')).toContain('MESSAGERIE.APPEL.MANQUE_AUDIO');
    expect(texte('m-3')).toContain('MESSAGERIE.APPEL.SANS_REPONSE_VIDEO');
    expect(el.querySelector('[data-message="m-2"] .bb-msg__appel--manque')).not.toBeNull();
    expect(el.querySelector('[data-message="m-1"] .bb-msg__coches')).toBeNull();
    el.querySelector<HTMLButtonElement>('[data-message="m-2"] [data-action="rappeler"]')!.click();
    expect(appels.appeler).toHaveBeenCalledWith(expect.objectContaining({ id: 'c-1' }), false);
  });

  it('dans la liste, la trace du dernier appel', () => {
    const c = conversation({ dernierMessage: { contenu: '', envoyeLe: MAINTENANT, deMoi: false, supprime: false, appel: { video: true, issue: 'MANQUE', duree: null } } });
    const { el } = monter({ c: null, conversations: [c] });
    expect(el.querySelector('[data-conversation="c-1"] [data-role="apercu-appel"]')?.textContent).toContain('MESSAGERIE.APPEL.MANQUE_VIDEO');
  });
});
