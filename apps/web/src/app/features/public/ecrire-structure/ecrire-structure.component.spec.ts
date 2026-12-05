// « Ecrire a la structure » (messagerie, lot 3) : le formulaire public.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { EcrireStructureComponent } from './ecrire-structure.component';
import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const STRUCTURE = { id: 'st-1', nom: 'Clinique du Fleuve', type: 'CLINIQUE', commune: 'Kaloum' };

function monter(o: { lecture?: 'erreur'; envoi?: 'erreur' } = {}) {
  const api = {
    get: vi.fn(() => (o.lecture === 'erreur' ? throwError(() => ({ status: 404 })) : of({ success: true, data: STRUCTURE }))),
    post: vi.fn(() => (o.envoi === 'erreur' ? throwError(() => ({ error: { error: 'Trop de messages' } })) : of({ success: true }))),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [EcrireStructureComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'st-1' }) } } },
      { provide: ApiService, useValue: api },
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  const fixture = TestBed.createComponent(EcrireStructureComponent);
  fixture.detectChanges();
  return { c: fixture.componentInstance, api, fixture, el: fixture.nativeElement as HTMLElement };
}

function remplir(c: EcrireStructureComponent, site = '') {
  c.saisir('nom', ' Mariama Bah ');
  c.saisir('email', 'mariama@exemple.gn');
  c.saisir('sujet', '');
  c.saisir('message', 'Ma fille a de la fievre depuis hier');
  c.saisir('site', site);
}

describe('ecrire a une structure', () => {
  it('affiche le nom de la structure, lu sur la page publique', () => {
    const { c, api, el } = monter();
    expect(api.get).toHaveBeenCalledWith('/boite-structure/public/st-1');
    expect(c.etat()).toBe('pret');
    expect(el.querySelector('[data-role="structure"]')?.textContent).toContain('Clinique du Fleuve');
  });

  it('une structure inconnue ou inactive : introuvable, sans formulaire', () => {
    const { c, el, fixture } = monter({ lecture: 'erreur' });
    fixture.detectChanges();
    expect(c.etat()).toBe('introuvable');
    expect(el.querySelector('[data-role="introuvable"]')).not.toBeNull();
    expect(el.querySelector('form')).toBeNull();
  });

  it('on n envoie qu un formulaire complet, aux bornes de l API', () => {
    const { c, api } = monter();
    c.saisir('nom', 'M');
    c.saisir('email', 'pas-une-adresse');
    c.saisir('message', 'court');
    expect(c.peutEnvoyer()).toBe(false);
    c.envoyer();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('envoie le message, sans sujet vide ni champ piege vide, puis le dit', () => {
    const { c, api, fixture, el } = monter();
    remplir(c);
    expect(c.peutEnvoyer()).toBe(true);
    c.envoyer();
    expect(api.post).toHaveBeenCalledWith('/boite-structure/public/st-1', {
      nom: 'Mariama Bah', email: 'mariama@exemple.gn', message: 'Ma fille a de la fievre depuis hier',
    });
    fixture.detectChanges();
    expect(c.envoye()).toBe(true);
    expect(el.querySelector('[data-role="envoye"]')).not.toBeNull();
    expect(c.formulaire().message).toBe('');
  });

  it('le champ piege rempli part tel quel : le serveur l ecarte en silence', () => {
    const { c, api } = monter();
    remplir(c, 'http://spam');
    c.envoyer();
    expect(api.post).toHaveBeenCalledWith('/boite-structure/public/st-1', expect.objectContaining({ site: 'http://spam' }));
  });

  it('un refus du serveur s affiche, et le texte reste', () => {
    const { c } = monter({ envoi: 'erreur' });
    remplir(c);
    c.envoyer();
    expect(c.erreur()).toBe('Trop de messages');
    expect(c.envoye()).toBe(false);
    expect(c.formulaire().message).toBe('Ma fille a de la fievre depuis hier');
  });
});
