// La case « Je ne suis pas un robot » (Google reCAPTCHA v2).
//
// Ce que ce fichier tient :
//   - sans cle de site, rien ne s'affiche et le script de Google n'est pas charge ;
//   - avec une cle, le script est charge une fois, la case dessinee avec la cle ;
//   - cocher emet le jeton ; expiration et reinitialisation emettent null ;
//   - la case pas apparue a temps (reseau lent) : un message propose de recharger.
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { DELAI_CHARGEMENT_MS, RecaptchaComponent } from './recaptcha.component';
import { oublierChargementRecaptcha } from './recaptcha-chargeur';
import { PlateformeService } from '../../services/plateforme.service';
import { I18nService } from '../../services/i18n.service';

@Component({
  standalone: true,
  imports: [RecaptchaComponent],
  template: `<app-recaptcha (jeton)="recu.push($event)" />`,
})
class Hote {
  recu: (string | null)[] = [];
}

const cleSite = signal<string | null>(null);

function monter() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [Hote],
    providers: [
      provideZonelessChangeDetection(),
      { provide: PlateformeService, useValue: { recaptchaCleSite: cleSite } },
      { provide: I18nService, useValue: { lang: signal('fr'), t: (cle: string) => cle } },
    ],
  });
  const fixture = TestBed.createComponent(Hote);
  fixture.detectChanges();
  return fixture;
}

const scriptsGoogle = () => Array.from(document.head.querySelectorAll('script')).filter((s) => s.src.includes('www.google.com/recaptcha'));

describe('app-recaptcha', () => {
  afterEach(() => {
    cleSite.set(null);
    oublierChargementRecaptcha();
    for (const s of scriptsGoogle()) s.remove();
    delete (window as unknown as Record<string, unknown>)['grecaptcha'];
  });

  it('sans cle de site : rien ne s affiche, aucun script charge', async () => {
    const fixture = monter();
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('.bb-recaptcha')).toBeNull();
    expect(scriptsGoogle()).toHaveLength(0);
  });

  it('avec une cle : charge le script, dessine la case, emet le jeton puis null', async () => {
    cleSite.set('cle-de-site-de-test');
    let options: { sitekey: string; callback: (t: string) => void; 'expired-callback': () => void } | undefined;
    const g = {
      render: vi.fn((_zone: HTMLElement, o: typeof options) => { options = o; return 7; }),
      reset: vi.fn(),
    };

    const fixture = monter();
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('.bb-recaptcha')).not.toBeNull();

    const [script] = scriptsGoogle();
    expect(script).toBeDefined();
    expect(script.src).toContain('render=explicit');
    expect(script.src).toContain('hl=fr');

    // Google appelle la fonction nommee dans « onload » une fois le script pret.
    const rappel = new URL(script.src).searchParams.get('onload')!;
    (window as unknown as Record<string, unknown>)['grecaptcha'] = g;
    ((window as unknown as Record<string, () => void>)[rappel])();
    await fixture.whenStable();

    expect(g.render).toHaveBeenCalledTimes(1);
    expect(options?.sitekey).toBe('cle-de-site-de-test');

    options!.callback('jeton-de-google');
    options!['expired-callback']();
    expect(fixture.componentInstance.recu).toEqual(['jeton-de-google', null]);

    const composant = fixture.debugElement.children[0].componentInstance as RecaptchaComponent;
    composant.reinitialiser();
    expect(g.reset).toHaveBeenCalledWith(7);
    expect(fixture.componentInstance.recu).toEqual(['jeton-de-google', null, null]);
  });

  it('la case pas apparue a temps : un message propose de recharger la page', async () => {
    vi.useFakeTimers();
    try {
      cleSite.set('cle-de-site-de-test');
      const fixture = monter();
      await vi.advanceTimersByTimeAsync(0);
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('[data-role="recaptcha-echec"]')).toBeNull();
      await vi.advanceTimersByTimeAsync(DELAI_CHARGEMENT_MS + 10);
      fixture.detectChanges();
      expect(el.querySelector('[data-role="recaptcha-echec"]')?.textContent).toContain('AUTH.RECAPTCHA_ECHEC');
    } finally {
      vi.useRealTimers();
    }
  });
});
