// La messagerie interne d'une structure (2026-12-05).
//
// Ce que ce fichier tient :
//   - le fil de l'equipe en tete, puis les conversations a deux ;
//   - choisir une conversation charge ses messages et la marque lue ;
//   - le fil d'equipe en lecture seule pour qui n'est pas responsable ;
//   - envoyer : le message s'ajoute, le brouillon se vide ; vide, rien ne part ;
//   - un message recu en direct s'ajoute a la conversation ouverte ;
//   - « Nouveau message » ouvre l'annuaire de l'equipe.
// Lot 5 :
//   - separateurs de jour ; photo et nom au premier message d'une serie ;
//   - les coches suivent la reception et la lecture, en direct ;
//   - « En ligne », « ecrit... » ;
//   - supprimer : le sien dans l'heure, avec confirmation ; pas celui d'un autre ;
//   - @ propose les membres et la mention part avec le message ;
//   - le bouton du son.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { Subject, of } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import { vi } from 'vitest';
import { etatMessageInterne } from '@baobaoheath/shared-types';
import type {
  ConversationView,
  EcritureEvent,
  EtatConversationEvent,
  MessageInterneView,
  MessageSupprimeEvent,
  PresenceEvent,
  RepereLectureView,
} from '@baobaoheath/shared-types';

import { MessagerieComponent, segments } from './messagerie.component';
import { MessagerieService } from '../../services/messagerie.service';
import { I18nService } from '../../services/i18n.service';
import { AuthService } from '../../../core/services/auth.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const MAINTENANT = new Date().toISOString();
const AWA = { id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, role: 'CAISSIER' as const, structure: 'Clinique du Fleuve' };
const EQUIPE: ConversationView = {
  id: 'c-e', type: 'EQUIPE', autre: null, nomStructure: 'Clinique du Fleuve', dernierMessage: null,
  dernierMessageLe: '2026-12-05T08:00:00Z', nonLus: 0, peutEcrire: false, enLigne: false, jeModere: false,
};
const AVEC_AWA: ConversationView = {
  id: 'c-1', type: 'DIRECTE', autre: AWA, nomStructure: 'Clinique du Fleuve',
  dernierMessage: { contenu: 'Bonjour', envoyeLe: '2026-12-05T09:00:00Z', deMoi: false, supprime: false },
  dernierMessageLe: '2026-12-05T09:00:00Z', nonLus: 2, peutEcrire: true, enLigne: false, jeModere: false,
};
const message = (id: string, idConversation: string, contenu: string, deMoi = false, envoyeLe = MAINTENANT): MessageInterneView => ({
  id, idConversation, contenu, envoyeLe, deMoi, supprime: false, mentions: [],
  expediteur: { id: deMoi ? 'u-moi' : 'u-awa', prenom: deMoi ? 'Fanta' : 'Awa', nom: deMoi ? 'Camara' : 'Bah', photoUrl: null, role: 'CAISSIER' },
});
const repere = (o: Partial<RepereLectureView> = {}): RepereLectureView => ({
  id: 'u-awa', prenom: 'Awa', nom: 'Bah', photoUrl: null, role: 'CAISSIER', recuJusquA: null, luJusquA: null, ...o,
});

interface Options {
  c?: string | null;
  conversations?: ConversationView[];
  messages?: MessageInterneView[];
  reperes?: RepereLectureView[];
}

function monter(o: Options = {}) {
  const direct = new Subject<MessageInterneView>();
  const etats = new Subject<EtatConversationEvent>();
  const presences = new Subject<PresenceEvent>();
  const ecritures = new Subject<EcritureEvent>();
  const suppressions = new Subject<MessageSupprimeEvent>();
  const service = {
    suivreNonLus: vi.fn(),
    sonActif: signal(true),
    basculerSon: vi.fn(),
    conversationOuverte: signal<string | null>(null),
    signalerEcriture: vi.fn(),
    arrivees: () => direct.asObservable(),
    etats: () => etats.asObservable(),
    presences: () => presences.asObservable(),
    ecritures: () => ecritures.asObservable(),
    suppressions: () => suppressions.asObservable(),
    conversations: vi.fn(() => of({ success: true, data: o.conversations ?? [EQUIPE, AVEC_AWA] })),
    messages: vi.fn(() => of({ success: true, data: o.messages ?? [message('m-1', 'c-1', 'Bonjour')] })),
    reperes: vi.fn(() => of({ success: true, data: o.reperes ?? [repere()] })),
    marquerLu: vi.fn(() => of({})),
    envoyer: vi.fn((id: string, contenu: string) => of({ success: true, data: message('m-2', id, contenu, true) })),
    supprimer: vi.fn(() => of({ success: true })),
    collegues: vi.fn(() => of({ success: true, data: [AWA] })),
    ouvrir: vi.fn(() => of({ success: true, data: AVEC_AWA })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [MessagerieComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: MessagerieService, useValue: service },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(o.c ? { c: o.c } : {}) } } },
      { provide: Router, useValue: { navigate: vi.fn(() => Promise.resolve(true)) } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: AuthService, useValue: { currentUser: signal({ id: 'u-moi', role: 'ADMIN_STRUCTURE' }) } },
      { provide: ToastrService, useValue: { success: vi.fn(), error: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(MessagerieComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, service, direct, etats, presences, ecritures, suppressions, rendre: () => fixture.detectChanges() };
}

describe('la messagerie', () => {
  it('le fil de l equipe en tete, puis les conversations a deux', () => {
    const { el } = monter();
    const noms = Array.from(el.querySelectorAll('.bb-msg__conv-nom')).map((n) => n.textContent?.trim());
    expect(noms).toEqual(['MESSAGERIE.FIL_EQUIPE', 'Awa Bah']);
    expect(el.querySelector('[data-conversation="c-1"] .bb-msg__non-lus')?.textContent?.trim()).toBe('2');
  });

  it('le lien de la cloche ouvre la conversation, la charge et la marque lue', () => {
    const { el, service } = monter({ c: 'c-1' });
    expect(service.messages).toHaveBeenCalledWith('c-1');
    expect(service.reperes).toHaveBeenCalledWith('c-1');
    expect(service.marquerLu).toHaveBeenCalledWith('c-1');
    expect(service.conversationOuverte()).toBe('c-1');
    expect(el.querySelector('[data-message="m-1"]')?.textContent).toContain('Bonjour');
    expect(el.querySelector('[data-conversation="c-1"] .bb-msg__non-lus')).toBeNull();
  });

  it('le fil de l equipe : en lecture seule pour qui n est pas responsable', () => {
    const { el } = monter({ c: 'c-e' });
    expect(el.querySelector('[data-role="saisie"]')).toBeNull();
    expect(el.querySelector('[data-etat="lecture-seule"]')?.textContent).toContain('MESSAGERIE.EQUIPE_LECTURE');
  });

  it('envoyer : le message s ajoute et le brouillon se vide ; vide, rien ne part', () => {
    const { el, fixture, service, rendre } = monter({ c: 'c-1' });
    fixture.componentInstance.brouillon.set('   ');
    fixture.componentInstance.envoyer();
    expect(service.envoyer).not.toHaveBeenCalled();

    const saisie = el.querySelector<HTMLTextAreaElement>('[data-role="saisie"]')!;
    saisie.value = 'Le patient arrive';
    saisie.dispatchEvent(new Event('input'));
    expect(service.signalerEcriture).toHaveBeenCalledWith('c-1');
    saisie.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    rendre();
    expect(service.envoyer).toHaveBeenCalledWith('c-1', 'Le patient arrive', []);
    expect(el.querySelector('[data-message="m-2"]')?.classList).toContain('bb-msg__bulle--moi');
    expect(fixture.componentInstance.brouillon()).toBe('');
  });

  it('Maj+Entree ne part pas : on passe a la ligne', () => {
    const { el, service } = monter({ c: 'c-1' });
    const saisie = el.querySelector<HTMLTextAreaElement>('[data-role="saisie"]')!;
    saisie.value = 'Ligne 1';
    saisie.dispatchEvent(new Event('input'));
    saisie.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
    expect(service.envoyer).not.toHaveBeenCalled();
  });

  it('un message recu en direct s ajoute a la conversation ouverte', () => {
    const { el, direct, rendre } = monter({ c: 'c-1' });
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

describe('la messagerie, lot 5', () => {
  it('un separateur par jour ; la photo seulement au premier message d une serie', () => {
    const { el } = monter({
      c: 'c-1',
      messages: [
        message('m-a', 'c-1', 'Hier soir', false, '2026-01-02T20:00:00Z'),
        message('m-b', 'c-1', 'Bonjour', false, MAINTENANT),
        message('m-c', 'c-1', 'Vous etes la ?', false, MAINTENANT),
      ],
    });
    const jours = Array.from(el.querySelectorAll('[data-role="jour"]')).map((j) => j.textContent?.trim());
    expect(jours).toHaveLength(2);
    expect(jours[1]).toBe('MESSAGERIE.AUJOURDHUI');
    expect(el.querySelectorAll('.bb-msg__auteur-photo app-avatar')).toHaveLength(2);
  });

  it('fil d equipe : le nom et le metier de l auteur au premier message', () => {
    const { el } = monter({ c: 'c-e', messages: [message('m-e', 'c-e', 'Reunion a 14 h')] });
    expect(el.querySelector('[data-message="m-e"] .bb-msg__auteur')?.textContent).toContain('Awa Bah');
    expect(el.querySelector('[data-message="m-e"] .bb-msg__auteur')?.textContent).toContain('ROLE.CAISSIER');
  });

  it('les coches : recu (double gris), puis lu (bleu) en direct', () => {
    const envoye = '2026-12-05T09:00:00Z';
    const { el, etats, rendre } = monter({
      c: 'c-1',
      messages: [message('m-moi', 'c-1', 'Vous avez le dossier ?', true, envoye)],
      reperes: [repere({ recuJusquA: '2026-12-05T09:01:00Z' })],
    });
    const coches = () => el.querySelector('[data-message="m-moi"] [data-etat]')?.getAttribute('data-etat');
    expect(coches()).toBe('RECU');
    etats.next({ idConversation: 'c-1', idUtilisateur: 'u-awa', recuJusquA: null, luJusquA: '2026-12-05T09:05:00Z' });
    rendre();
    expect(coches()).toBe('LU');
    expect(el.querySelector('[data-message="m-moi"] .bb-msg__coches--lu')).not.toBeNull();
  });

  it('« En ligne » et « ecrit... » dans la tete de la conversation', () => {
    const { el, presences, ecritures, rendre } = monter({ c: 'c-1' });
    presences.next({ idUtilisateur: 'u-awa', enLigne: true });
    rendre();
    expect(el.querySelector('[data-conversation="c-1"] [data-role="en-ligne"]')).not.toBeNull();
    expect(el.querySelector('[data-role="sous-titre"]')?.textContent).toContain('MESSAGERIE.EN_LIGNE');
    ecritures.next({ idConversation: 'c-1', idUtilisateur: 'u-awa', prenom: 'Awa' });
    rendre();
    expect(el.querySelector('[data-role="sous-titre"]')?.textContent).toContain('MESSAGERIE.ECRIT_SEUL');
  });

  it('supprimer son message : toucher, supprimer, confirmer ; il devient « supprime »', () => {
    const { el, service, rendre } = monter({ c: 'c-1', messages: [message('m-moi', 'c-1', 'Erreur de patient', true)] });
    el.querySelector<HTMLElement>('[data-message="m-moi"]')!.click();
    rendre();
    el.querySelector<HTMLButtonElement>('[data-action="supprimer"]')!.click();
    rendre();
    expect(service.supprimer).not.toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('[data-action="confirmer-suppression"]')!.click();
    rendre();
    expect(service.supprimer).toHaveBeenCalledWith('c-1', 'm-moi');
    expect(el.querySelector('[data-message="m-moi"] [data-role="supprime"]')?.textContent).toContain('MESSAGERIE.SUPPRIME');
  });

  it('le message d un autre, ou le sien apres une heure : pas de suppression', () => {
    const { el, rendre } = monter({
      c: 'c-1',
      messages: [message('m-awa', 'c-1', 'Bonjour'), message('m-vieux', 'c-1', 'Ancien', true, '2026-01-01T08:00:00Z')],
    });
    for (const id of ['m-awa', 'm-vieux']) {
      el.querySelector<HTMLElement>(`[data-message="${id}"]`)!.click();
      rendre();
      expect(el.querySelector('[data-action="supprimer"]')).toBeNull();
    }
  });

  it('une suppression recue en direct efface le texte', () => {
    const { el, suppressions, rendre } = monter({ c: 'c-1' });
    suppressions.next({ idConversation: 'c-1', idMessage: 'm-1' });
    rendre();
    expect(el.querySelector('[data-message="m-1"]')?.textContent).not.toContain('Bonjour');
    expect(el.querySelector('[data-message="m-1"] [data-role="supprime"]')).not.toBeNull();
  });

  it('@ dans le fil d equipe propose les membres ; la mention part avec l annonce', () => {
    const equipe = { ...EQUIPE, peutEcrire: true, jeModere: true };
    const { el, service, rendre } = monter({ c: 'c-e', conversations: [equipe, AVEC_AWA], messages: [], reperes: [repere(), repere({ id: 'u-ib', prenom: 'Ibrahima', nom: 'Sow' })] });
    const saisie = el.querySelector<HTMLTextAreaElement>('[data-role="saisie"]')!;
    saisie.value = 'Rappel @Aw';
    saisie.setSelectionRange(saisie.value.length, saisie.value.length);
    saisie.dispatchEvent(new Event('input'));
    rendre();
    const proposes = Array.from(el.querySelectorAll('[data-mention]')).map((b) => b.getAttribute('data-mention'));
    expect(proposes).toEqual(['u-awa']);
    saisie.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    rendre();
    expect(el.querySelector('[data-role="suggestions"]')).toBeNull();
    expect(service.envoyer).not.toHaveBeenCalled();
    saisie.value = 'Rappel @Awa Bah la caisse ferme a 18 h';
    saisie.dispatchEvent(new Event('input'));
    saisie.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(service.envoyer).toHaveBeenCalledWith('c-e', 'Rappel @Awa Bah la caisse ferme a 18 h', ['u-awa']);
  });

  it('le bouton du son bascule le reglage', () => {
    const { el, service } = monter();
    el.querySelector<HTMLButtonElement>('[data-role="son"]')!.click();
    expect(service.basculerSon).toHaveBeenCalled();
  });
});

describe('les mentions et les coches, en calcul', () => {
  it('une mention qui me vise est marquee', () => {
    const m = { ...message('m', 'c', 'Merci @Awa Bah et @Ibrahima Sow'), mentions: [{ id: 'u-awa', prenom: 'Awa', nom: 'Bah' }, { id: 'u-ib', prenom: 'Ibrahima', nom: 'Sow' }] };
    expect(segments(m, 'u-ib')).toEqual([
      { texte: 'Merci ', mention: false, moi: false },
      { texte: '@Awa Bah', mention: true, moi: false },
      { texte: ' et ', mention: false, moi: false },
      { texte: '@Ibrahima Sow', mention: true, moi: true },
    ]);
  });

  it('dans l equipe, lu seulement quand tous ont lu', () => {
    const envoye = '2026-12-05T09:00:00Z';
    const apres = '2026-12-05T10:00:00Z';
    expect(etatMessageInterne(envoye, [])).toBe('ENVOYE');
    expect(etatMessageInterne(envoye, [{ recuJusquA: apres, luJusquA: apres }, { recuJusquA: null, luJusquA: null }])).toBe('ENVOYE');
    expect(etatMessageInterne(envoye, [{ recuJusquA: apres, luJusquA: apres }, { recuJusquA: apres, luJusquA: null }])).toBe('RECU');
    expect(etatMessageInterne(envoye, [{ recuJusquA: apres, luJusquA: apres }, { recuJusquA: null, luJusquA: apres }])).toBe('LU');
  });
});
