// La messagerie interne d'une structure (2026-12-05).
//
// Ce que ce fichier tient :
//   - le fil de l'equipe en tete, puis les conversations a deux ;
//   - choisir une conversation charge ses messages et la marque lue ;
//   - le fil d'equipe en lecture seule pour qui n'est pas responsable ;
//   - envoyer : le message s'ajoute, le brouillon se vide ; vide, rien ne part ;
//   - un message recu en direct s'ajoute a la conversation ouverte ;
//   - « Nouveau message » ouvre l'annuaire de l'equipe.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { Subject, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import type { ConversationView, MessageInterneView } from '@baobaoheath/shared-types';

import { MessagerieComponent } from './messagerie.component';
import { MessagerieService } from '../../services/messagerie.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const AWA = { id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, role: 'CAISSIER' as const, structure: 'Clinique du Fleuve' };
const EQUIPE: ConversationView = {
  id: 'c-e', type: 'EQUIPE', autre: null, nomStructure: 'Clinique du Fleuve', dernierMessage: null,
  dernierMessageLe: '2026-12-05T08:00:00Z', nonLus: 0, peutEcrire: false,
};
const AVEC_AWA: ConversationView = {
  id: 'c-1', type: 'DIRECTE', autre: AWA, nomStructure: 'Clinique du Fleuve',
  dernierMessage: { contenu: 'Bonjour', envoyeLe: '2026-12-05T09:00:00Z', deMoi: false },
  dernierMessageLe: '2026-12-05T09:00:00Z', nonLus: 2, peutEcrire: true,
};
const message = (id: string, idConversation: string, contenu: string, deMoi = false): MessageInterneView => ({
  id, idConversation, contenu, envoyeLe: '2026-12-05T09:00:00Z', deMoi,
  expediteur: { id: deMoi ? 'u-moi' : 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null },
});

function monter(c: string | null = null) {
  const direct = new Subject<MessageInterneView>();
  const service = {
    suivreNonLus: vi.fn(),
    arrivees: () => direct.asObservable(),
    conversations: vi.fn(() => of({ success: true, data: [EQUIPE, AVEC_AWA] })),
    messages: vi.fn(() => of({ success: true, data: [message('m-1', 'c-1', 'Bonjour')] })),
    marquerLu: vi.fn(() => of({})),
    envoyer: vi.fn((id: string, contenu: string) => of({ success: true, data: message('m-2', id, contenu, true) })),
    collegues: vi.fn(() => of({ success: true, data: [AWA] })),
    ouvrir: vi.fn(() => of({ success: true, data: AVEC_AWA })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [MessagerieComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: MessagerieService, useValue: service },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(c ? { c } : {}) } } },
      { provide: Router, useValue: { navigate: vi.fn(() => Promise.resolve(true)) } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(MessagerieComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, service, direct, rendre: () => fixture.detectChanges() };
}

describe('la messagerie', () => {
  it('le fil de l equipe en tete, puis les conversations a deux', () => {
    const { el } = monter();
    const noms = Array.from(el.querySelectorAll('.bb-msg__conv-nom')).map((n) => n.textContent?.trim());
    expect(noms).toEqual(['MESSAGERIE.FIL_EQUIPE', 'Awa Bah']);
    expect(el.querySelector('[data-conversation="c-1"] .bb-msg__non-lus')?.textContent?.trim()).toBe('2');
  });

  it('le lien de la cloche ouvre la conversation, la charge et la marque lue', () => {
    const { el, service } = monter('c-1');
    expect(service.messages).toHaveBeenCalledWith('c-1');
    expect(service.marquerLu).toHaveBeenCalledWith('c-1');
    expect(el.querySelector('[data-message="m-1"]')?.textContent).toContain('Bonjour');
    expect(el.querySelector('[data-conversation="c-1"] .bb-msg__non-lus')).toBeNull();
  });

  it('le fil de l equipe : en lecture seule pour qui n est pas responsable', () => {
    const { el } = monter('c-e');
    expect(el.querySelector('[data-role="saisie"]')).toBeNull();
    expect(el.querySelector('[data-etat="lecture-seule"]')?.textContent).toContain('MESSAGERIE.EQUIPE_LECTURE');
  });

  it('envoyer : le message s ajoute et le brouillon se vide ; vide, rien ne part', () => {
    const { el, fixture, service, rendre } = monter('c-1');
    fixture.componentInstance.brouillon.set('   ');
    fixture.componentInstance.envoyer();
    expect(service.envoyer).not.toHaveBeenCalled();

    const saisie = el.querySelector<HTMLTextAreaElement>('[data-role="saisie"]')!;
    saisie.value = 'Le patient arrive';
    saisie.dispatchEvent(new Event('input'));
    saisie.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    rendre();
    expect(service.envoyer).toHaveBeenCalledWith('c-1', 'Le patient arrive');
    expect(el.querySelector('[data-message="m-2"]')?.classList).toContain('bb-msg__bulle--moi');
    expect(fixture.componentInstance.brouillon()).toBe('');
  });

  it('Maj+Entree ne part pas : on passe a la ligne', () => {
    const { el, service } = monter('c-1');
    const saisie = el.querySelector<HTMLTextAreaElement>('[data-role="saisie"]')!;
    saisie.value = 'Ligne 1';
    saisie.dispatchEvent(new Event('input'));
    saisie.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
    expect(service.envoyer).not.toHaveBeenCalled();
  });

  it('un message recu en direct s ajoute a la conversation ouverte', () => {
    const { el, direct, rendre } = monter('c-1');
    direct.next(message('m-9', 'c-1', 'Je descends'));
    rendre();
    expect(el.querySelector('[data-message="m-9"]')?.textContent).toContain('Je descends');
  });

  it('« Nouveau message » ouvre l annuaire ; choisir un collegue ouvre la conversation', () => {
    const { el, service, rendre } = monter();
    el.querySelector<HTMLButtonElement>('[data-role="nouveau"]')!.click();
    rendre();
    const awa = el.querySelector<HTMLButtonElement>('[data-collegue="u-awa"]')!;
    expect(awa.textContent).toContain('ROLE.CAISSIER');
    awa.click();
    rendre();
    expect(service.ouvrir).toHaveBeenCalledWith('u-awa');
    expect(service.messages).toHaveBeenCalledWith('c-1');
  });
});
