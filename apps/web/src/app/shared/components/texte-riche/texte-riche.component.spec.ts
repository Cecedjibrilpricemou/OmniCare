// Un texte mis en forme des pages publiques (lot B, 2026-12-13).
//
// Ce que ce fichier tient :
//   - un texte d'origine s'affiche tel quel, en un paragraphe ;
//   - le texte du super-admin est mis en forme : gras, italique, titres,
//     listes, liens ;
//   - rien n'est injecte comme HTML : une balise reste du texte ;
//   - un lien vers un autre site s'ouvre a part, sans acces a la page ;
//   - un lien dangereux n'est jamais un lien.
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { TexteRicheComponent } from './texte-riche.component';
import { I18nService } from '../../services/i18n.service';

@Component({
  standalone: true,
  imports: [TexteRicheComponent],
  template: `<app-texte-riche class="hote" [cle]="cle()" [params]="params()" [texte]="texte()" />`,
})
class HoteComponent {
  readonly cle = signal<string | undefined>('PUBLIC.FAQ.CARE.Q2.ANSWER');
  readonly params = signal<Record<string, string> | undefined>(undefined);
  readonly texte = signal<string | undefined>(undefined);
}

async function monter(texte?: string) {
  localStorage.setItem('bb-lang', 'fr');
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [HoteComponent],
    providers: [provideZonelessChangeDetection(), provideRouter([])],
  });
  const i18n = TestBed.inject(I18nService);
  i18n.appliquerTextes({ fr: {}, en: {} });
  const fixture = TestBed.createComponent(HoteComponent);
  if (texte !== undefined) fixture.componentInstance.texte.set(texte);
  fixture.detectChanges();
  await fixture.whenStable();
  const rendre = async () => { fixture.detectChanges(); await fixture.whenStable(); };
  const el = fixture.nativeElement.querySelector('.hote') as HTMLElement;
  return { fixture, el, i18n, rendre };
}

describe('un texte mis en forme', () => {
  it('le texte d origine s affiche tel quel, en un seul paragraphe', async () => {
    const { el, i18n } = await monter();
    expect(el.querySelectorAll('p').length).toBe(1);
    expect(el.textContent!.trim()).toBe(i18n.origine('PUBLIC.FAQ.CARE.Q2.ANSWER', 'fr'));
  });

  it('le texte du super-admin est mis en forme, et suit sa publication', async () => {
    const { el, i18n, rendre } = await monter();
    i18n.remplacerTexte('PUBLIC.FAQ.CARE.Q2.ANSWER', 'fr', '# Oui\nUn *mot* et _un autre_.\n\n- premier\n- second\n\n1. un\n2. deux');
    await rendre();
    expect(el.querySelector('h3')?.textContent).toBe('Oui');
    expect(el.querySelector('p strong')?.textContent).toBe('mot');
    expect(el.querySelector('p em')?.textContent).toBe('un autre');
    expect(el.querySelector('p')?.textContent).toBe('Un mot et un autre.');
    expect([...el.querySelectorAll('ul li')].map((li) => li.textContent)).toEqual(['premier', 'second']);
    expect(el.querySelectorAll('ol li').length).toBe(2);
  });

  it('une balise reste du texte : rien n est injecte comme HTML', async () => {
    const { el } = await monter('<img src=x onerror="alert(1)"> *gras*');
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it('un lien vers un autre site s ouvre a part ; une page du site reste dans le site', async () => {
    const { el } = await monter('Voir [le site](https://omnicare.gn) ou [la FAQ](/faq#soins).');
    const [externe, interne] = [...el.querySelectorAll('a')];
    expect(externe!.getAttribute('href')).toBe('https://omnicare.gn');
    expect(externe!.getAttribute('target')).toBe('_blank');
    expect(externe!.getAttribute('rel')).toBe('noopener noreferrer');
    expect(interne!.getAttribute('href')).toBe('/faq#soins');
    expect(interne!.getAttribute('target')).toBeNull();
  });

  it('un lien dangereux n est jamais un lien', async () => {
    const { el } = await monter('[clic](javascript:alert(1)) [autre](//pirate.example)');
    expect(el.querySelector('a')).toBeNull();
  });

  it('les lignes d un paragraphe sont gardees', async () => {
    const { el } = await monter('ligne un\nligne deux');
    expect(el.querySelectorAll('p br').length).toBe(1);
  });
});
