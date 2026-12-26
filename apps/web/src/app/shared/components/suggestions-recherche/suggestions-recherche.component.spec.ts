// Les propositions pendant la frappe (2026-12-26).
//
// Ce qui compte ici : rien ne part avant deux lettres ni avant la pause de
// frappe, la liste dit qu'un nom mal ecrit n'existe pas et propose les plus
// proches, le clavier la parcourt, Echap la ferme, et un choix ne la rouvre
// pas quand le champ recoit le nom choisi.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import type { SuggestionRechercheView, SuggestionsRechercheView } from '@baobaoheath/shared-types';

import { ATTENTE_FRAPPE_MS, SuggestionsRechercheComponent } from './suggestions-recherche.component';
import { RechercheService } from '../../../core/services/recherche.service';
import { I18nService } from '../../services/i18n.service';
import { PlateformeService } from '../../services/plateforme.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string, params?: Record<string, string | number>): string {
    return params ? `${cle} ${Object.values(params).join(' ')}` : cle;
  }
}

const PARA: SuggestionRechercheView = { type: 'PRODUIT', libelle: 'Paracétamol 500 mg', id: null, typeStructure: null, detail: 'Paracétamol' };
const PASTEUR: SuggestionRechercheView = { type: 'STRUCTURE', libelle: 'Clinique Pasteur', id: 's1', typeStructure: 'CLINIQUE', detail: 'Conakry' };

const attendre = () => new Promise((r) => setTimeout(r, ATTENTE_FRAPPE_MS + 60));

function monter(reponse: SuggestionsRechercheView | 'panne' = { trouve: true, suggestions: [PARA, PASTEUR] }) {
  const suggestions = vi.fn(() => (reponse === 'panne' ? throwError(() => new Error('hors ligne')) : of({ success: true, data: reponse })));
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [SuggestionsRechercheComponent],
    providers: [
      provideZonelessChangeDetection(),
      { provide: RechercheService, useValue: { suggestions } },
      { provide: I18nService, useClass: I18nMaquette },
      { provide: PlateformeService, useValue: { nom: () => 'OmniCare' } },
    ],
  });
  const fixture = TestBed.createComponent(SuggestionsRechercheComponent);
  fixture.componentRef.setInput('idListe', 'liste-test');
  const choix: SuggestionRechercheView[] = [];
  fixture.componentInstance.choisi.subscribe((s) => choix.push(s));
  fixture.detectChanges();
  const c = fixture.componentInstance;
  const el = fixture.nativeElement as HTMLElement;
  const taper = async (texte: string) => {
    fixture.componentRef.setInput('texte', texte);
    fixture.detectChanges();
    await attendre();
    fixture.detectChanges();
  };
  const touche = (key: string) => {
    const e = new KeyboardEvent('keydown', { key, cancelable: true });
    c.clavier(e);
    fixture.detectChanges();
    return e;
  };
  return { fixture, c, el, suggestions, choix, taper, touche };
}

describe('les propositions pendant la frappe', () => {
  it('rien ne part avec une seule lettre', async () => {
    const { c, suggestions, taper } = monter();
    c.surFocus();
    await taper('p');
    expect(suggestions).not.toHaveBeenCalled();
    expect(c.ouvert()).toBe(false);
  });

  it('une seule demande apres la pause de frappe, avec la portee', async () => {
    const { fixture, c, suggestions, taper } = monter();
    fixture.componentRef.setInput('portee', 'produits');
    c.surFocus();
    fixture.componentRef.setInput('texte', 'pa');
    fixture.detectChanges();
    fixture.componentRef.setInput('texte', 'par');
    fixture.detectChanges();
    await taper('para');
    expect(suggestions).toHaveBeenCalledTimes(1);
    expect(suggestions).toHaveBeenCalledWith('para', 'produits');
  });

  it('affiche les noms trouves, avec leur sorte', async () => {
    const { c, el, taper } = monter();
    c.surFocus();
    await taper('pa');
    const options = el.querySelectorAll('[role="option"]');
    expect(options).toHaveLength(2);
    expect(options[0]!.textContent).toContain('Paracétamol 500 mg');
    expect(options[0]!.textContent).toContain('PUBLIC.SUGG.PRODUIT');
    expect(options[1]!.textContent).toContain('LANDING.STRUCT_TYPE_CLINIQUE');
    expect(el.querySelector('[data-role="introuvable"]')).toBeNull();
  });

  it('un nom mal ecrit : la liste dit qu il n existe pas, et propose les plus proches', async () => {
    const { c, el, taper } = monter({ trouve: false, suggestions: [PARA] });
    c.surFocus();
    await taper('paracetmol');
    const alerte = el.querySelector('[data-role="introuvable"]');
    expect(alerte?.textContent).toContain('PUBLIC.SUGG.INTROUVABLE paracetmol OmniCare');
    expect(alerte?.textContent).toContain('PUBLIC.SUGG.VOULIEZ');
    expect(el.querySelectorAll('[role="option"]')).toHaveLength(1);
  });

  it('rien de proche : le message seul, sans « vouliez-vous dire »', async () => {
    const { c, el, taper } = monter({ trouve: false, suggestions: [] });
    c.surFocus();
    await taper('zzzz');
    expect(el.querySelector('[data-role="introuvable"]')?.textContent).not.toContain('PUBLIC.SUGG.VOULIEZ');
    expect(el.querySelector('[role="listbox"]')).toBeNull();
  });

  it('les fleches parcourent la liste, Entree choisit', async () => {
    const { c, choix, taper, touche } = monter();
    c.surFocus();
    await taper('pa');
    touche('ArrowDown');
    expect(c.actifId()).toBe('liste-test-0');
    touche('ArrowDown');
    touche('ArrowDown');
    expect(c.actifId()).toBe('liste-test-0'); // on revient au debut
    touche('ArrowUp');
    expect(c.actifId()).toBe('liste-test-1');
    const e = touche('Enter');
    expect(e.defaultPrevented).toBe(true);
    expect(choix).toEqual([PASTEUR]);
    expect(c.ouvert()).toBe(false);
  });

  it('Entree sans surbrillance laisse le formulaire chercher', async () => {
    const { c, choix, taper, touche } = monter();
    c.surFocus();
    await taper('pa');
    const e = touche('Enter');
    expect(e.defaultPrevented).toBe(false);
    expect(choix).toEqual([]);
  });

  it('Echap ferme, une nouvelle lettre rouvre', async () => {
    const { c, taper, touche } = monter();
    c.surFocus();
    await taper('pa');
    touche('Escape');
    expect(c.ouvert()).toBe(false);
    await taper('par');
    expect(c.ouvert()).toBe(true);
  });

  it('un clic choisit, et le nom recu par le champ ne rouvre pas la liste', async () => {
    const { fixture, c, el, choix, taper } = monter();
    c.surFocus();
    await taper('pa');
    (el.querySelectorAll('[role="option"]')[0] as HTMLElement).click();
    expect(choix).toEqual([PARA]);
    fixture.componentRef.setInput('texte', PARA.libelle);
    fixture.detectChanges();
    expect(c.ouvert()).toBe(false);
  });

  it('sans le focus, la liste reste fermee', async () => {
    const { c, taper } = monter();
    await taper('pa');
    expect(c.ouvert()).toBe(false);
    c.surFocus();
    expect(c.ouvert()).toBe(true);
    c.surBlur();
    expect(c.ouvert()).toBe(false);
  });

  it('une panne de la recherche ne gene pas la saisie', async () => {
    const { c, el, taper } = monter('panne');
    c.surFocus();
    await taper('pa');
    expect(c.ouvert()).toBe(false);
    expect(el.querySelector('[data-role="suggestions"]')).toBeNull();
  });
});
