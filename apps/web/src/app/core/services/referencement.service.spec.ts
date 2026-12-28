// Le titre et la description de chaque page du site public, pour Google
// (2026-12-28). Les pages privees portent « noindex ».
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Meta } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { vi } from 'vitest';

import { ReferencementService, cheminDe, pageDeLAdresse } from './referencement.service';
import { ESPACE_APPLICATION, type EspaceApplication } from '../espace/espace-application';
import { I18nService } from '../../shared/services/i18n.service';
import { PlateformeService } from '../../shared/services/plateforme.service';

function monter(espace: EspaceApplication = 'front') {
  const evenements = new Subject<unknown>();
  const nom = signal('OmniCare');
  let titrePage: ((n: string) => string) | null = null;
  const plateforme = {
    nom,
    definirTitrePage: vi.fn((t: ((n: string) => string) | null) => { titrePage = t; }),
  };
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: Router, useValue: { events: evenements } },
      { provide: PlateformeService, useValue: plateforme },
      { provide: ESPACE_APPLICATION, useValue: espace },
    ],
  });
  const doc = TestBed.inject(DOCUMENT);
  doc.head.querySelectorAll('meta[name="robots"], meta[name="description"], meta[property^="og:"], link[rel="canonical"]').forEach((e) => e.remove());
  const service = TestBed.inject(ReferencementService);
  const i18n = TestBed.inject(I18nService);
  i18n.setLang('fr');
  service.demarrer();
  const ouvrir = (url: string) => {
    evenements.next(new NavigationEnd(1, url, url));
    TestBed.tick();
  };
  const meta = TestBed.inject(Meta);
  return {
    service, ouvrir, nom, plateforme, i18n, doc,
    titre: () => (titrePage ? titrePage(nom()) : nom()),
    contenu: (attr: string) => meta.getTag(attr)?.content ?? null,
    canonique: () => doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.getAttribute('href') ?? null,
  };
}

describe('pageDeLAdresse', () => {
  it('reconnait les pages publiques, sans tenir compte de « ? » ni de « # »', () => {
    expect(pageDeLAdresse('/')).toEqual({ type: 'liste', cle: 'ACCUEIL', chemin: '' });
    expect(pageDeLAdresse('/faq?x=1#q')).toEqual({ type: 'liste', cle: 'FAQ', chemin: 'faq' });
    expect(pageDeLAdresse('/#how')).toEqual({ type: 'liste', cle: 'ACCUEIL', chemin: '' });
  });

  it('attend le chargement de la page d une pharmacie', () => {
    expect(pageDeLAdresse('/pharmacie/ph-1?q=doliprane')).toEqual({ type: 'attente', chemin: 'pharmacie/ph-1' });
  });

  it('tout le reste est prive', () => {
    for (const url of ['/patient/dossier', '/auth/login', '/q/patient/AB12', '/structures/s1/ecrire', '/inconnue', '/pharmacie']) {
      expect(pageDeLAdresse(url), url).toEqual({ type: 'privee' });
    }
  });

  it('cheminDe', () => {
    expect(cheminDe('/a-propos/')).toBe('a-propos');
  });
});

describe('ReferencementService', () => {
  it("le titre, la description, l'apercu et l'adresse de reference d'une page publique", () => {
    const r = monter();
    r.ouvrir('/faq');
    expect(r.titre()).toBe('Questions fréquentes — OmniCare');
    expect(r.contenu('name="description"')).toContain('Les réponses à vos questions sur OmniCare');
    expect(r.contenu('property="og:title"')).toBe('Questions fréquentes — OmniCare');
    expect(r.contenu('property="og:site_name"')).toBe('OmniCare');
    expect(r.canonique()).toBe(`${r.doc.location.origin}/faq`);
    expect(r.contenu('name="robots"')).toBeNull();
  });

  it('suit le nom de la plateforme et la langue', () => {
    const r = monter();
    r.ouvrir('/a-propos');
    r.nom.set('Santé Plus');
    TestBed.tick();
    expect(r.titre()).toBe('À propos — Santé Plus');
    r.i18n.setLang('en');
    TestBed.tick();
    expect(r.titre()).toBe('About — Santé Plus');
  });

  it('une page privee : noindex, le nom seul, sans adresse de reference', () => {
    const r = monter();
    r.ouvrir('/faq');
    r.ouvrir('/patient/dossier');
    expect(r.contenu('name="robots"')).toBe('noindex');
    expect(r.titre()).toBe('OmniCare');
    expect(r.canonique()).toBeNull();
    // Et de retour sur une page publique, plus de noindex.
    r.ouvrir('/');
    expect(r.contenu('name="robots"')).toBeNull();
    expect(r.titre()).toBe('OmniCare — la santé numérique en Guinée');
  });

  it("la page d'une pharmacie prend son nom et son quartier une fois chargee", () => {
    const r = monter();
    r.ouvrir('/pharmacie/ph-1');
    expect(r.titre()).toBe('OmniCare');
    expect(r.contenu('name="robots"')).toBeNull();
    r.service.definirPharmacie('Pharmacie du Port', 'Kaloum');
    TestBed.tick();
    expect(r.titre()).toBe('Pharmacie du Port, pharmacie à Kaloum — OmniCare');
    expect(r.contenu('name="description"')).toContain('Pharmacie du Port : adresse, téléphone');
    expect(r.canonique()).toBe(`${r.doc.location.origin}/pharmacie/ph-1`);
  });

  it('une pharmacie sans commune, puis une pharmacie introuvable', () => {
    const r = monter();
    r.ouvrir('/pharmacie/ph-1');
    r.service.definirPharmacie('Pharmacie du Port', '');
    TestBed.tick();
    expect(r.titre()).toBe('Pharmacie du Port, pharmacie — OmniCare');
    r.ouvrir('/pharmacie/ph-2');
    r.service.marquerIntrouvable();
    TestBed.tick();
    expect(r.contenu('name="robots"')).toBe('noindex');
  });

  it("ignore une pharmacie chargee alors qu'on a quitte sa page", () => {
    const r = monter();
    r.ouvrir('/faq');
    r.service.definirPharmacie('Pharmacie du Port', 'Kaloum');
    TestBed.tick();
    expect(r.titre()).toBe('Questions fréquentes — OmniCare');
  });

  it("ne touche ni l'espace professionnel ni le back-office", () => {
    for (const espace of ['pro', 'admin'] as const) {
      const r = monter(espace);
      r.ouvrir('/patient/dossier');
      expect(r.plateforme.definirTitrePage).not.toHaveBeenCalled();
      expect(r.contenu('name="robots"')).toBeNull();
    }
  });
});
