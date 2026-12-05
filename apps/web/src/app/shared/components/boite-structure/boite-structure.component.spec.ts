// La boite de la structure (messagerie, lot 3) : lire, repondre, ranger.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ToastrService } from 'ngx-toastr';
import type { MessageStructureView, PageBoiteStructureView } from '@baobaoheath/shared-types';

import { BoiteStructureComponent } from './boite-structure.component';
import { BoiteStructureService } from '../../services/boite-structure.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const MESSAGE: MessageStructureView = {
  id: 'm-1', nom: 'Mariama Bah', email: 'mariama@exemple.gn', sujet: null, message: 'Ma fille a de la fievre',
  origine: 'FORMULAIRE', piecesJointes: 0, luLe: null, archiveLe: null, creeLe: '2026-12-05T10:00:00Z', reponses: [],
};

function page(o: Partial<PageBoiteStructureView> = {}): PageBoiteStructureView {
  return {
    structure: { id: 'st-1', nom: 'Clinique du Fleuve', email: 'contact@fleuve.gn', adresseBoite: null, adresseModifiable: false },
    messages: [MESSAGE], meta: { total: 1, page: 1, limit: 30, totalPages: 1 }, nonLus: 1, ...o,
  };
}

function monter(o: { page?: PageBoiteStructureView; repondre?: 'erreur' } = {}) {
  const service = {
    lister: vi.fn(() => of({ success: true, data: o.page ?? page() })),
    lire: vi.fn(() => of({ success: true, data: { ...MESSAGE, luLe: '2026-12-05T11:00:00Z' } })),
    modifier: vi.fn(() => of({ success: true, data: MESSAGE })),
    repondre: vi.fn(() => (o.repondre === 'erreur'
      ? throwError(() => ({ error: { error: 'Aucun expediteur de courriel configure' } }))
      : of({ success: true, data: { ...MESSAGE, reponses: [{ id: 'r-1', contenu: 'Venez demain', envoyeLe: '2026-12-05T12:00:00Z', auteur: 'Fanta Camara' }] } }))),
  };
  const toastr = { success: vi.fn(), error: vi.fn() };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [BoiteStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: BoiteStructureService, useValue: service },
      { provide: ToastrService, useValue: toastr },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(BoiteStructureComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, service, toastr, fixture, el: fixture.nativeElement as HTMLElement };
}

describe('la boite de la structure', () => {
  it('charge ce qui reste a traiter, et le QR qui mene au site public', () => {
    const { c, service } = monter();
    expect(service.lister).toHaveBeenCalledWith('TOUS', 1);
    expect(c.messages()).toHaveLength(1);
    expect(c.nonLus()).toBe(1);
    expect(c.lien()).toMatch(/\/q\/structure\/st-1$/);
  });

  it('sans e-mail de contact, la page le dit', () => {
    const { el, fixture } = monter({ page: page({ structure: { id: 'st-1', nom: 'Clinique du Fleuve', email: null, adresseBoite: null, adresseModifiable: false } }) });
    fixture.detectChanges();
    expect(el.querySelector('[data-role="sans-email"]')).not.toBeNull();
    expect(el.querySelector('[data-role="adresse"]')).toBeNull();
  });

  it('lot 4 : l adresse de la structure s affiche ; le responsable la change une fois', () => {
    const structure = { id: 'st-1', nom: 'Clinique du Fleuve', email: null, adresseBoite: 'clinique-du-fleuve@boite.exemple.gn', adresseModifiable: true };
    const { c, el, fixture, service } = monter({ page: page({ structure }) });
    (service as unknown as { changerAdresse: ReturnType<typeof vi.fn> }).changerAdresse = vi.fn(() => of({ success: true, data: { adresse: 'fleuve-kaloum@boite.exemple.gn' } }));
    fixture.detectChanges();
    expect(el.querySelector('[data-role="adresse-valeur"]')?.textContent).toContain('clinique-du-fleuve@boite.exemple.gn');
    expect(el.querySelector('[data-role="sans-email"]')).toBeNull();
    expect(c.domaine()).toBe('boite.exemple.gn');
    c.nouvelleAdresse.set('-mauvaise');
    expect(c.adresseValide()).toBe(false);
    c.nouvelleAdresse.set('Fleuve-Kaloum');
    c.changerAdresse();
    expect((service as unknown as { changerAdresse: ReturnType<typeof vi.fn> }).changerAdresse).toHaveBeenCalledWith('fleuve-kaloum');
    expect(c.structure()).toEqual(expect.objectContaining({ adresseBoite: 'fleuve-kaloum@boite.exemple.gn', adresseModifiable: false }));
    fixture.detectChanges();
    expect(el.querySelector('[data-role="adresse-form"]')).toBeNull();
  });

  it('lot 4 : un courriel recu le dit, avec ses pieces jointes non reprises', () => {
    const recu = { ...MESSAGE, origine: 'EMAIL' as const, piecesJointes: 2 };
    const { c, el, fixture } = monter({ page: page({ messages: [recu] }) });
    c.ouvert.set(recu);
    fixture.detectChanges();
    expect(el.querySelector('[data-role="origine-email"]')).not.toBeNull();
    expect(el.querySelector('[data-role="pieces-jointes"]')).not.toBeNull();
  });

  it('ouvrir un message le marque lu ; le texte s affiche en texte brut', () => {
    const { c, service, fixture, el } = monter({ page: page({ messages: [{ ...MESSAGE, message: '<b>fievre</b>' }] }) });
    c.ouvrir(c.messages()[0]!);
    expect(service.lire).toHaveBeenCalledWith('m-1');
    expect(c.nonLus()).toBe(0);
    c.ouvert.set({ ...MESSAGE, message: '<b>fievre</b>' });
    fixture.detectChanges();
    const corps = el.querySelector('[data-role="message"]')!;
    expect(corps.textContent).toContain('<b>fievre</b>');
    expect(corps.querySelector('b')).toBeNull();
  });

  it('repondre : la reponse part, puis s affiche sous le message', () => {
    const { c, service, toastr } = monter();
    c.ouvrir(c.messages()[0]!);
    expect(c.peutRepondre()).toBe(false);
    c.reponse.set('  Venez demain  ');
    c.repondre();
    expect(service.repondre).toHaveBeenCalledWith('m-1', 'Venez demain');
    expect(c.ouvert()!.reponses).toHaveLength(1);
    expect(c.reponse()).toBe('');
    expect(toastr.success).toHaveBeenCalledWith('BOITE_STRUCTURE.REPONSE_OK');
  });

  it('le champ de reponse a le style de la plateforme, et compte les caracteres', () => {
    const { c, el, fixture } = monter();
    c.ouvrir(c.messages()[0]!);
    c.reponse.set('Venez demain');
    fixture.detectChanges();
    expect(el.querySelector('textarea#bx-reponse')?.classList.contains('bb-input')).toBe(true);
    expect(el.querySelector('[data-role="compteur"]')?.textContent?.trim()).toBe(`12 / ${c.max}`);
  });

  it('un envoi refuse : l erreur du serveur s affiche, et la reponse reste a l ecran', () => {
    const { c, toastr } = monter({ repondre: 'erreur' });
    c.ouvrir(c.messages()[0]!);
    c.reponse.set('Venez demain');
    c.repondre();
    expect(toastr.error).toHaveBeenCalledWith('Aucun expediteur de courriel configure');
    expect(c.reponse()).toBe('Venez demain');
  });

  it('archiver range le message et recharge la liste', () => {
    const { c, service } = monter();
    c.ouvrir(c.messages()[0]!);
    c.basculerArchive();
    expect(service.modifier).toHaveBeenCalledWith('m-1', { archive: true });
    expect(c.ouvert()).toBeNull();
    expect(service.lister).toHaveBeenCalledTimes(2);
  });
});
