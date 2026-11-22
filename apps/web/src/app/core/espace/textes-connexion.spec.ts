// La page de connexion de chaque espace (V2, decision du 2026-11-22).
//
// Ce que ce fichier tient :
//   - chaque espace a son titre et son champ d'identifiant ; la V1 garde les siens ;
//   - le back-office a un panneau sobre : ni photo, ni pastilles, ni points ;
//   - l'espace pro a son propre panneau, quelle que soit la page d'authentification ;
//   - chaque cle existe en francais et en anglais.
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { TEXTES_CONNEXION } from './textes-connexion';
import { ESPACE_APPLICATION, type EspaceApplication } from './espace-application';
import { AuthShellComponent } from '../../shared/components/auth-shell/auth-shell.component';
import { I18nService } from '../../shared/services/i18n.service';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

class I18nMaquette {
  readonly lang = signal<'fr' | 'en'>('fr');
  t(cle: string): string { return cle; }
  toggle(): void {}
}

function monter(espace: EspaceApplication) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    imports: [AuthShellComponent],
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      { provide: ESPACE_APPLICATION, useValue: espace },
      { provide: I18nService, useClass: I18nMaquette },
      provideHttpClient(),
      provideHttpClientTesting(),
    ],
  });
  const fixture = TestBed.createComponent(AuthShellComponent);
  fixture.componentRef.setInput('titleKey', 'AUTH.REGISTER.WELCOME_TITLE');
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('les textes de connexion par espace', () => {
  it("chaque espace a son titre et son champ d'identifiant ; la V1 garde les siens", () => {
    expect(TEXTES_CONNEXION.v1.titre).toBe('AUTH.LOGIN.TITLE');
    const titres = (['front', 'pro', 'admin'] as const).map((e) => TEXTES_CONNEXION[e].titre);
    expect(new Set(titres).size).toBe(3);
    expect(TEXTES_CONNEXION.pro.identifiant).toBe('AUTH.ESPACE.PRO_IDENTIFIANT');
  });

  it('chaque cle existe en francais et en anglais', () => {
    const lire = (lg: string) => JSON.parse(readFileSync(join(process.cwd(), 'src', 'app', 'shared', 'i18n', `${lg}.json`), 'utf8'));
    const valeur = (d: Record<string, unknown>, cle: string) => cle.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], d);
    for (const lg of ['fr', 'en']) {
      const d = lire(lg);
      for (const t of Object.values(TEXTES_CONNEXION)) {
        for (const cle of [t.titre, t.sousTitre, t.identifiant, t.identifiantExemple, t.identifiantAide, t.panneauTitre, t.panneauTexte, ...t.panneauPoints]) {
          expect(typeof valeur(d, cle), `${lg} ${cle}`).toBe('string');
        }
      }
    }
  });
});

describe('le panneau de droite', () => {
  it('le back-office : sobre, sans photo, ni pastilles, ni points', () => {
    const el = monter('admin');
    expect(el.querySelector('.bb-auth__visual--sobre')).not.toBeNull();
    expect(el.querySelector('.bb-auth__visual-photo')).toBeNull();
    expect(el.querySelector('.bb-auth__visual-chip')).toBeNull();
    expect(el.querySelector('.bb-auth__visual-points')).toBeNull();
    expect(el.querySelector('.bb-auth__visual-title')!.textContent).toContain('AUTH.ESPACE.ADMIN_PANNEAU_TITRE');
  });

  it("l'espace pro : son propre message, quelle que soit la page", () => {
    const el = monter('pro');
    expect(el.querySelector('.bb-auth__visual-title')!.textContent).toContain('AUTH.ESPACE.PRO_PANNEAU_TITRE');
    expect(el.querySelectorAll('.bb-auth__visual-points li')).toHaveLength(3);
    expect(el.querySelector('.bb-auth__visual-photo')).not.toBeNull();
  });

  it('le front-office et la V1 : le message que la page demande', () => {
    for (const espace of ['front', 'v1'] as const) {
      const el = monter(espace);
      expect(el.querySelector('.bb-auth__visual-title')!.textContent).toContain('AUTH.REGISTER.WELCOME_TITLE');
      expect(el.querySelector('.bb-auth__visual--sobre')).toBeNull();
    }
  });
});
