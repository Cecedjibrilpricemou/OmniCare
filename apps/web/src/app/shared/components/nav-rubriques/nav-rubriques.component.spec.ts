// Le menu lateral en rubriques depliantes (2026-12-05).
//
// Ce que ce fichier tient :
//   - le tableau de bord est un lien direct ; les autres rubriques sont des
//     titres qui se deplient ;
//   - une seule rubrique ouverte a la fois ; la rubrique de la page en cours
//     s'ouvre d'elle-meme, et reste marquee si on la referme ;
//   - une rubrique fermee est inerte (ses liens ne prennent pas le focus) ;
//   - barre repliee sur ses icones : rien n'est inerte ;
//   - une rubrique sans icone (menu du personnel) reste a plat.
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { NavRubriquesComponent, routeCouvre } from './nav-rubriques.component';
import type { RubriqueNav } from '../../../core/navigation/menu-directeur';
import { I18nService } from '../../services/i18n.service';
import { LayoutService } from '../../services/layout.service';

@Component({ standalone: true, template: '' })
class Vide {}

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
}

const RUBRIQUES: RubriqueNav[] = [
  { titreKey: 'R.PILOTAGE', direct: true, items: [{ labelKey: 'L.TDB', icon: 'pi-home', route: '/hopital/pilotage' }] },
  { titreKey: 'R.ARGENT', icon: 'pi-wallet', items: [
    { labelKey: 'L.FINANCES', icon: 'pi-chart-line', route: '/hopital/finances' },
    { labelKey: 'L.TARIFS', icon: 'pi-wallet', route: '/hopital/tarifs' },
  ] },
  { titreKey: 'R.EQUIPE', icon: 'pi-users', items: [
    { labelKey: 'L.AGENTS', icon: 'pi-users', route: '/hopital/agents' },
    { labelKey: 'L.METIERS', icon: 'pi-briefcase', route: '/hopital/metiers' },
  ] },
];

async function monter(url: string, rubriques = RUBRIQUES, repliee = false) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [NavRubriquesComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([{ path: '**', component: Vide }]),
      { provide: I18nService, useClass: I18nMaquette },
      { provide: LayoutService, useValue: { repliee: signal(repliee), estMobile: signal(false) } },
    ],
  });
  await TestBed.inject(Router).navigateByUrl(url);
  const fixture = TestBed.createComponent(NavRubriquesComponent);
  fixture.componentRef.setInput('rubriques', rubriques);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const groupe = (cle: string) => el.querySelector<HTMLElement>(`[data-rubrique="${cle}"]`)!;
  const titre = (cle: string) => groupe(cle).querySelector<HTMLButtonElement>('.bb-nav__groupe-titre')!;
  const corps = (cle: string) => groupe(cle).querySelector<HTMLElement>('.bb-nav__groupe-corps')!;
  return { fixture, el, groupe, titre, corps, rendre: () => fixture.detectChanges() };
}

describe('le menu en rubriques depliantes', () => {
  it('le tableau de bord est un lien direct, sans titre', async () => {
    const { el } = await monter('/hopital/pilotage');
    expect(el.querySelector('[data-rubrique="R.PILOTAGE"]')).toBeNull();
    expect(el.querySelector('a[href="/hopital/pilotage"]')).not.toBeNull();
    expect(el.querySelectorAll('.bb-nav__groupe-titre')).toHaveLength(2);
  });

  it('la rubrique de la page en cours s ouvre d elle-meme', async () => {
    const { titre, corps } = await monter('/hopital/tarifs?onglet=1');
    expect(titre('R.ARGENT').getAttribute('aria-expanded')).toBe('true');
    expect(corps('R.ARGENT').hasAttribute('inert')).toBe(false);
    expect(titre('R.EQUIPE').getAttribute('aria-expanded')).toBe('false');
    expect(corps('R.EQUIPE').hasAttribute('inert')).toBe(true);
    expect(titre('R.ARGENT').getAttribute('aria-controls')).toBe(corps('R.ARGENT').id);
  });

  it('une seule rubrique ouverte a la fois', async () => {
    const { titre, rendre } = await monter('/hopital/finances');
    titre('R.EQUIPE').click();
    rendre();
    expect(titre('R.EQUIPE').getAttribute('aria-expanded')).toBe('true');
    expect(titre('R.ARGENT').getAttribute('aria-expanded')).toBe('false');
  });

  it('refermee, la rubrique de la page en cours reste marquee', async () => {
    const { titre, rendre } = await monter('/hopital/finances');
    expect(titre('R.ARGENT').classList).not.toContain('bb-nav__groupe-titre--actif');
    titre('R.ARGENT').click();
    rendre();
    expect(titre('R.ARGENT').getAttribute('aria-expanded')).toBe('false');
    expect(titre('R.ARGENT').classList).toContain('bb-nav__groupe-titre--actif');
    expect(titre('R.EQUIPE').classList).not.toContain('bb-nav__groupe-titre--actif');
  });

  it('naviguer vers une autre rubrique l ouvre', async () => {
    const { titre, rendre } = await monter('/hopital/finances');
    await TestBed.inject(Router).navigateByUrl('/hopital/agents');
    rendre();
    expect(titre('R.EQUIPE').getAttribute('aria-expanded')).toBe('true');
    expect(titre('R.ARGENT').getAttribute('aria-expanded')).toBe('false');
  });

  it('barre repliee sur ses icones : aucune rubrique n est inerte', async () => {
    const { corps } = await monter('/hopital/finances', RUBRIQUES, true);
    expect(corps('R.EQUIPE').hasAttribute('inert')).toBe(false);
  });

  it('le menu du personnel, sans icone, reste a plat', async () => {
    const { el } = await monter('/hopital/admission', [
      { titreKey: 'COMMON.NAVIGATION', items: [{ labelKey: 'L.ADMISSION', icon: 'pi-user-plus', route: '/hopital/admission' }] },
    ]);
    expect(el.querySelector('.bb-nav__section')!.textContent).toContain('COMMON.NAVIGATION');
    expect(el.querySelector('.bb-nav__groupe')).toBeNull();
    expect(el.querySelector('a[href="/hopital/admission"]')).not.toBeNull();
  });

  it('une rubrique d une seule page s affiche en lien direct ; une rubrique vide disparait', async () => {
    const { el } = await monter('/hopital/finances', [
      ...RUBRIQUES.slice(0, 2),
      { titreKey: 'R.STOCK', icon: 'pi-box', items: [{ labelKey: 'L.STOCK', icon: 'pi-box', route: '/hopital/stock' }] },
      { titreKey: 'R.VIDE', icon: 'pi-cog', items: [] },
    ]);
    expect(el.querySelector('[data-rubrique="R.STOCK"]')).toBeNull();
    expect(el.querySelector('a[href="/hopital/stock"]')).not.toBeNull();
    expect(el.querySelector('[data-rubrique="R.VIDE"]')).toBeNull();
    expect(el.querySelectorAll('.bb-nav__groupe-titre')).toHaveLength(1);
  });

  it('une entree choisie previent la coquille', async () => {
    const { fixture, el } = await monter('/hopital/finances');
    let prevenue = 0;
    fixture.componentInstance.navigue.subscribe(() => prevenue++);
    el.querySelector<HTMLAnchorElement>('a[href="/hopital/tarifs"]')!.click();
    expect(prevenue).toBe(1);
  });
});

describe('une page et ses sous-pages', () => {
  it('couvre la page, ses sous-pages, sa requete ; pas un nom voisin', () => {
    expect(routeCouvre('/hopital/agents', '/hopital/agents')).toBe(true);
    expect(routeCouvre('/hopital/agents', '/hopital/agents/a-1')).toBe(true);
    expect(routeCouvre('/hopital/agents', '/hopital/agents?x=1#y')).toBe(true);
    expect(routeCouvre('/hopital/agents', '/hopital/agents-archives')).toBe(false);
  });
});
