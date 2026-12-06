// Lot M6a (2026-12-06) : les fichiers joints de la messagerie.
//
// Ce que ce fichier tient :
//   - le trombone ouvre le selecteur ; le fichier choisi s'affiche avant l'envoi
//     et le texte devient sa legende ; on peut le retirer ;
//   - trop gros (plus de 25 Mo), il est refuse tout de suite, sans partir ;
//   - une petite photo s'affiche seule et s'agrandit ; une grande se demande ;
//   - un document se telecharge sous son nom ;
//   - dans la liste, un fichier sans texte s'annonce par son genre.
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

const MAINTENANT = new Date().toISOString();
const AWA = { id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, role: 'CAISSIER' as const, structure: 'Clinique du Fleuve' };
const conversation = (o: Partial<ConversationView> = {}): ConversationView => ({
  id: 'c-1', type: 'DIRECTE', autre: AWA, nomStructure: 'Clinique du Fleuve',
  dernierMessage: { contenu: 'Bonjour', envoyeLe: MAINTENANT, deMoi: false, supprime: false },
  dernierMessageLe: MAINTENANT, nonLus: 0, peutEcrire: true, enLigne: false, jeModere: false, ...o,
});
const fichier = (o: Partial<FichierMessageView> = {}): FichierMessageView => ({
  id: 'f-1', nom: 'photo.jpg', type: 'image/jpeg', genre: 'IMAGE', taille: 200_000, ...o,
});
const message = (id: string, contenu: string, f: FichierMessageView | null = null, deMoi = false): MessageInterneView => ({
  id, idConversation: 'c-1', contenu, envoyeLe: MAINTENANT, deMoi, supprime: false, mentions: [], fichier: f,
  expediteur: { id: deMoi ? 'u-moi' : 'u-awa', prenom: deMoi ? 'Fanta' : 'Awa', nom: deMoi ? 'Camara' : 'Bah', photoUrl: null, role: 'CAISSIER' },
});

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
    envoyerFichier: vi.fn((id: string, f: File, legende: string) =>
      of({ success: true, data: message('m-2', legende, fichier({ id: 'f-2', nom: f.name, genre: 'DOCUMENT', type: 'application/pdf' }), true) })),
    fichier: vi.fn(() => of(new Blob(['octets']))),
    supprimer: vi.fn(),
    collegues: vi.fn(() => of({ success: true, data: [AWA] })),
    ouvrir: vi.fn(),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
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
  return { fixture, el, service, toastr, rendre: () => fixture.detectChanges() };
}

/** Choisir un fichier comme le ferait le selecteur du navigateur. */
function choisir(el: HTMLElement, f: File) {
  const input = el.querySelector<HTMLInputElement>('[data-role="selecteur"]')!;
  Object.defineProperty(input, 'files', { value: [f], configurable: true });
  input.dispatchEvent(new Event('change'));
}

let numero = 0;
beforeEach(() => {
  numero = 0;
  URL.createObjectURL = vi.fn(() => `blob:test-${++numero}`);
  URL.revokeObjectURL = vi.fn();
});

describe('les fichiers de la messagerie', () => {
  it('le trombone ouvre le selecteur', () => {
    const { el } = monter();
    const input = el.querySelector<HTMLInputElement>('[data-role="selecteur"]')!;
    const clic = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    el.querySelector<HTMLButtonElement>('[data-action="joindre"]')!.click();
    expect(clic).toHaveBeenCalled();
  });

  it('le fichier choisi s affiche, le texte devient sa legende, et il part', () => {
    const { el, fixture, service, rendre } = monter();
    choisir(el, new File(['%PDF-1.7'], 'resultats.pdf', { type: 'application/pdf' }));
    rendre();
    expect(el.querySelector('[data-role="piece"]')?.textContent).toContain('resultats.pdf');
    expect(el.querySelector<HTMLTextAreaElement>('[data-role="saisie"]')!.placeholder).toBe('MESSAGERIE.FICHIER.LEGENDE');
    // Sans texte, le bouton d'envoi est actif : le fichier suffit.
    expect(el.querySelector<HTMLButtonElement>('[data-role="envoyer"]')!.disabled).toBe(false);

    fixture.componentInstance.brouillon.set('Le bilan de ce matin');
    fixture.componentInstance.envoyer();
    rendre();
    expect(service.envoyerFichier).toHaveBeenCalledWith('c-1', expect.any(File), 'Le bilan de ce matin');
    expect(service.envoyer).not.toHaveBeenCalled();
    expect(el.querySelector('[data-message="m-2"] [data-fichier="DOCUMENT"]')?.textContent).toContain('resultats.pdf');
    expect(el.querySelector('[data-role="piece"]')).toBeNull();
    expect(fixture.componentInstance.brouillon()).toBe('');
  });

  it('une photo choisie se montre en apercu, et se retire', () => {
    const { el, fixture, rendre } = monter();
    choisir(el, new File(['jpeg'], 'plaie.jpg', { type: 'image/jpeg' }));
    rendre();
    expect(fixture.componentInstance.apercuPiece()).toBe('blob:test-1');
    el.querySelector<HTMLButtonElement>('[data-action="retirer-piece"]')!.click();
    rendre();
    expect(el.querySelector('[data-role="piece"]')).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1');
  });

  it('changer de conversation retire le fichier choisi : il ne part pas a quelqu un d autre', () => {
    const { el, fixture, rendre } = monter({ conversations: [conversation(), conversation({ id: 'c-2' })] });
    choisir(el, new File(['%PDF-1.7'], 'resultats.pdf', { type: 'application/pdf' }));
    rendre();
    expect(fixture.componentInstance.piece()).not.toBeNull();
    fixture.componentInstance.choisir('c-2');
    rendre();
    expect(fixture.componentInstance.piece()).toBeNull();
    expect(el.querySelector('[data-role="piece"]')).toBeNull();
  });

  it('plus de 25 Mo : refuse tout de suite, rien ne part', () => {
    const { el, toastr, service, rendre } = monter();
    const gros = new File(['x'], 'film.mp4', { type: 'video/mp4' });
    Object.defineProperty(gros, 'size', { value: 26 * 1024 * 1024 });
    choisir(el, gros);
    rendre();
    expect(toastr.error).toHaveBeenCalledWith('MESSAGERIE.FICHIER.TROP_GROS', 'COMMON.ERROR_TITLE');
    expect(el.querySelector('[data-role="piece"]')).toBeNull();
    expect(service.envoyerFichier).not.toHaveBeenCalled();
  });

  it('une petite photo s affiche seule et s agrandit', () => {
    const { el, service, rendre } = monter({ messages: [message('m-1', '', fichier())] });
    rendre();
    expect(service.fichier).toHaveBeenCalledWith('f-1');
    const vignette = el.querySelector<HTMLButtonElement>('[data-message="m-1"] [data-action="agrandir"]')!;
    expect(vignette.querySelector('img')?.getAttribute('src')).toBe('blob:test-1');

    vignette.click();
    rendre();
    const visionneuse = el.querySelector<HTMLElement>('[data-role="visionneuse"]')!;
    expect(visionneuse.querySelector('img')?.getAttribute('src')).toBe('blob:test-1');
    visionneuse.click();
    rendre();
    expect(el.querySelector('[data-role="visionneuse"]')).toBeNull();
  });

  it('une grande photo ne se charge que sur demande, une seule fois', () => {
    const grande = fichier({ id: 'f-9', taille: 4 * 1024 * 1024 });
    const { el, service, rendre } = monter({ messages: [message('m-1', 'La radio', grande)] });
    rendre();
    expect(service.fichier).not.toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('[data-message="m-1"] [data-action="charger"]')!.click();
    rendre();
    expect(service.fichier).toHaveBeenCalledTimes(1);
    expect(el.querySelector('[data-message="m-1"] [data-action="agrandir"] img')).not.toBeNull();
  });

  it('un document se telecharge sous son nom', () => {
    const doc = fichier({ id: 'f-3', nom: 'protocole.pdf', type: 'application/pdf', genre: 'DOCUMENT' });
    const { el, service, rendre } = monter({ messages: [message('m-1', '', doc)] });
    rendre();
    expect(service.fichier).not.toHaveBeenCalled();
    let nom = '';
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { nom = this.download; });
    el.querySelector<HTMLButtonElement>('[data-message="m-1"] [data-action="telecharger"]')!.click();
    expect(service.fichier).toHaveBeenCalledWith('f-3');
    expect(nom).toBe('protocole.pdf');
    clic.mockRestore();
  });

  it('dans la liste, un fichier sans texte s annonce par son genre', () => {
    const c = conversation({ dernierMessage: { contenu: '', envoyeLe: MAINTENANT, deMoi: false, supprime: false, fichier: 'IMAGE' } });
    const { el } = monter({ c: null, conversations: [c] });
    expect(el.querySelector('[data-conversation="c-1"] [data-role="apercu-fichier"]')?.textContent).toContain('MESSAGERIE.FICHIER.GENRE.IMAGE');
  });
});
