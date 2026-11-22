// L'assistant IA, cote ecran.
//
// Ce que ce fichier tient :
//   - sans cle d'IA sur le serveur, aucun bouton ;
//   - l'avertissement (pas de dossier, pas d'avis medical, rien de garde) est
//     lu avant la premiere question ;
//   - la question part avec la conversation et la langue de l'ecran ;
//   - une question sans reponse revient dans la zone de saisie, et sort du fil ;
//   - une longue conversation n'emporte que sa fin, en commencant par une question ;
//   - plus de question restante : la saisie se ferme.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { MessageAssistant } from '@baobaoheath/shared-types';

import { AssistantComponent, derniersEchanges } from './assistant.component';
import { AssistantService } from '../../../core/services/assistant.service';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('en');
  t(cle: string): string { return cle; }
}

function monter(disponible = true, restantes = 5) {
  const service = {
    etat: vi.fn(() => of({ success: true, data: { disponible, restantes, limiteParJour: 30 } })),
    poser: vi.fn(() => of({ success: true, data: { reponse: 'Ouvrez « Mes ordonnances ».', restantes: restantes - 1 } })),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AssistantComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: AssistantService, useValue: service },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(AssistantComponent);
  fixture.detectChanges();
  return { fixture, c: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, service };
}

describe("l'assistant", () => {
  it("sans cle d'IA sur le serveur, aucun bouton", () => {
    const { el } = monter(false);
    expect(el.querySelector('.asst-bouton')).toBeNull();
  });

  it("l'avertissement se lit avant la premiere question", () => {
    const { el, fixture } = monter();
    (el.querySelector('.asst-bouton') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('.asst__avertissement')!.textContent).toContain('ASSISTANT.AVERTISSEMENT');
    expect(el.querySelector('.asst__compteur')!.textContent).toContain('ASSISTANT.RESTANTES');
  });

  it("la question part avec la conversation et la langue de l'ecran", () => {
    const { c, service } = monter();
    c.saisie = '  Où voir mon ordonnance ?  ';
    c.envoyer();
    expect(service.poser).toHaveBeenCalledWith({ messages: [{ role: 'user', contenu: 'Où voir mon ordonnance ?' }], langue: 'en' });
    expect(c.messages().map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(c.restantes()).toBe(4);
    expect(c.saisie).toBe('');
  });

  it('une question sans reponse revient dans la saisie et sort du fil', () => {
    const { c, service } = monter();
    service.poser.mockReturnValue(throwError(() => ({ status: 503, error: { error: 'Indisponible' } })));
    c.saisie = 'Bonjour';
    c.envoyer();
    expect(c.messages()).toEqual([]);
    expect(c.saisie).toBe('Bonjour');
    expect(c.erreur()).toBe('Indisponible');
  });

  it('trop de questions : le compteur est relu aupres du serveur', () => {
    const { c, service } = monter();
    service.poser.mockReturnValue(throwError(() => ({ status: 429, error: { error: 'Limite' } })));
    service.etat.mockReturnValue(of({ success: true, data: { disponible: true, restantes: 0, limiteParJour: 30 } }));
    c.saisie = 'Bonjour';
    c.envoyer();
    expect(c.restantes()).toBe(0);
    expect(c.peutEnvoyer()).toBe(false);
  });

  it("plus de question restante : la saisie se ferme", async () => {
    const { el, fixture, c } = monter(true, 0);
    c.basculer();
    fixture.detectChanges();
    // ngModel applique l'etat desactive au tour suivant.
    await fixture.whenStable();
    fixture.detectChanges();
    expect((el.querySelector('.asst__saisie textarea') as HTMLTextAreaElement).disabled).toBe(true);
  });

  it('une longue conversation n emporte que sa fin, en commencant par une question', () => {
    const longue: MessageAssistant[] = Array.from({ length: 25 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', contenu: String(i) }));
    const fin = derniersEchanges(longue);
    expect(fin.length).toBeLessThanOrEqual(20);
    expect(fin[0]!.role).toBe('user');
    expect(fin[fin.length - 1]!.contenu).toBe('24');
  });
});
