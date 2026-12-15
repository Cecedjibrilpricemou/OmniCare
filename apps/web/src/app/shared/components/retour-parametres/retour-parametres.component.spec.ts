// « Retour aux parametres », sur les pages ouvertes depuis une carte (2026-12-15).
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { RetourParametresComponent } from './retour-parametres.component';
import { I18nService } from '../../services/i18n.service';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

@Component({ standalone: true, template: '' })
class PageVide {}

@Component({
  standalone: true,
  imports: [RetourParametresComponent],
  template: `<app-retour-parametres [routes]="routes()" cible="/hopital/parametres" />`,
})
class Hote {
  readonly routes = signal<string[]>(['/hopital/tarifs', '/hopital/profil']);
}

async function monter(url: string, routes?: string[]) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [Hote],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([{ path: '**', component: PageVide }]),
      { provide: I18nService, useClass: I18nMaquette },
    ],
  });
  await TestBed.inject(Router).navigateByUrl(url);
  const fixture = TestBed.createComponent(Hote);
  if (routes) fixture.componentInstance.routes.set(routes);
  fixture.detectChanges();
  await fixture.whenStable();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('le retour aux parametres', () => {
  it('sur une page d une carte : un lien vers la page Parametres', async () => {
    const { el } = await monter('/hopital/tarifs');
    const lien = el.querySelector('[data-role="retour-parametres"]');
    expect(lien?.getAttribute('href')).toBe('/hopital/parametres');
    expect(lien?.textContent).toContain('PARAMETRES.RETOUR');
  });

  it('aussi sous une page d une carte, et malgre une requete', async () => {
    expect((await monter('/hopital/profil/logo')).el.querySelector('[data-role="retour-parametres"]')).not.toBeNull();
    expect((await monter('/hopital/tarifs?onglet=1')).el.querySelector('[data-role="retour-parametres"]')).not.toBeNull();
  });

  it('pas sur les pages de tous les jours, ni sur une adresse qui commence pareil', async () => {
    expect((await monter('/hopital/finances')).el.querySelector('[data-role="retour-parametres"]')).toBeNull();
    expect((await monter('/hopital/tarifs-anciens')).el.querySelector('[data-role="retour-parametres"]')).toBeNull();
  });

  it('jamais pour qui n a pas la page Parametres (un agent delegue)', async () => {
    const { el } = await monter('/hopital/tarifs', []);
    expect(el.querySelector('[data-role="retour-parametres"]')).toBeNull();
  });

  it('suit la navigation', async () => {
    const { fixture, el } = await monter('/hopital/finances');
    await TestBed.inject(Router).navigateByUrl('/hopital/profil');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(el.querySelector('[data-role="retour-parametres"]')).not.toBeNull();
  });
});
