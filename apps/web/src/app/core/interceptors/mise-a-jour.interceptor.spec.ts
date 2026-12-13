// A3 (2026-12-13) : pendant une mise a jour, un message clair, et les
// lectures relues toutes seules.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ATTENTES_MISE_A_JOUR_MS, CODE_MISE_A_JOUR, miseAJourInterceptor } from './mise-a-jour.interceptor';

const NGINX = { success: false, code: 'MISE_A_JOUR', error: 'La plateforme se met à jour. Réessayez dans une minute.' };
const MESSAGE_FR = 'La plateforme se met à jour. Réessayez dans une minute.';

function monter() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(withInterceptors([miseAJourInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  return { http: TestBed.inject(HttpClient), serveur: TestBed.inject(HttpTestingController) };
}

function suivre<T>(obs: import('rxjs').Observable<T>) {
  const etat: { valeur?: T; erreur?: HttpErrorResponse } = {};
  obs.subscribe({ next: (v) => (etat.valeur = v), error: (e: HttpErrorResponse) => (etat.erreur = e) });
  return etat;
}

const repondre502 = (serveur: HttpTestingController, url: string, corps: string | object = NGINX) =>
  serveur.expectOne(url).flush(corps, { status: 502, statusText: 'Bad Gateway' });

describe('l intercepteur de mise a jour', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('relit une lecture apres 5, 10 puis 15 secondes', () => {
    expect(ATTENTES_MISE_A_JOUR_MS).toEqual([5_000, 10_000, 15_000]);
  });

  it('une lecture qui revient pendant les essais passe sans erreur', () => {
    const { http, serveur } = monter();
    const etat = suivre(http.get('/api/v1/textes'));

    repondre502(serveur, '/api/v1/textes');
    vi.advanceTimersByTime(4_999);
    serveur.expectNone('/api/v1/textes');
    vi.advanceTimersByTime(1);
    repondre502(serveur, '/api/v1/textes');
    vi.advanceTimersByTime(10_000);
    serveur.expectOne('/api/v1/textes').flush({ success: true, data: [1] });

    expect(etat.erreur).toBeUndefined();
    expect(etat.valeur).toEqual({ success: true, data: [1] });
    serveur.verify();
  });

  it('apres trois essais, l erreur porte le message clair', () => {
    const { http, serveur } = monter();
    const etat = suivre(http.get('/api/v1/textes'));

    repondre502(serveur, '/api/v1/textes');
    for (const attente of ATTENTES_MISE_A_JOUR_MS) {
      vi.advanceTimersByTime(attente);
      repondre502(serveur, '/api/v1/textes');
    }

    expect(etat.erreur?.status).toBe(502);
    expect(etat.erreur?.error).toEqual({ success: false, code: CODE_MISE_A_JOUR, error: MESSAGE_FR });
    serveur.verify();
  });

  it('un envoi n est jamais rejoue, mais dit aussi le message clair', () => {
    const { http, serveur } = monter();
    const etat = suivre(http.post('/api/v1/ventes', { a: 1 }));

    repondre502(serveur, '/api/v1/ventes');
    vi.advanceTimersByTime(60_000);
    serveur.expectNone('/api/v1/ventes');

    expect(etat.erreur?.error).toEqual({ success: false, code: CODE_MISE_A_JOUR, error: MESSAGE_FR });
    serveur.verify();
  });

  it('une page 502 sans message (un autre relais) compte aussi comme une mise a jour', () => {
    const { http, serveur } = monter();
    const etat = suivre(http.post('/api/v1/ventes', {}));
    repondre502(serveur, '/api/v1/ventes', '<html>502 Bad Gateway</html>');
    expect(etat.erreur?.error.code).toBe(CODE_MISE_A_JOUR);
  });

  it('le 502 de l API, avec son propre message, reste tel quel et n est pas relu', () => {
    const { http, serveur } = monter();
    const corps = { success: false, error: 'La passerelle de paiement a refuse la demande' };
    const etat = suivre(http.get('/api/v1/paiements/1'));

    repondre502(serveur, '/api/v1/paiements/1', corps);
    vi.advanceTimersByTime(60_000);
    serveur.expectNone('/api/v1/paiements/1');

    expect(etat.erreur?.error).toEqual(corps);
    serveur.verify();
  });

  it.each([[500, 'Erreur interne du serveur'], [503, 'indisponible'], [404, 'Route non trouvee'], [401, 'Session expirée']])(
    'une autre erreur (%s) passe telle quelle, sans nouvel essai', (status, message) => {
      const { http, serveur } = monter();
      const etat = suivre(http.get('/api/v1/x'));

      serveur.expectOne('/api/v1/x').flush({ success: false, error: message }, { status, statusText: 'x' });
      vi.advanceTimersByTime(60_000);
      serveur.expectNone('/api/v1/x');

      expect(etat.erreur?.status).toBe(status);
      expect(etat.erreur?.error).toEqual({ success: false, error: message });
      serveur.verify();
    });

  it('le message suit la langue de l ecran', () => {
    localStorage.setItem('bb-lang', 'en');
    try {
      const { http, serveur } = monter();
      const etat = suivre(http.post('/api/v1/ventes', {}));
      repondre502(serveur, '/api/v1/ventes');
      expect(etat.erreur?.error.error).toBe('The platform is being updated. Please try again in a minute.');
    } finally {
      localStorage.removeItem('bb-lang');
    }
  });
});

describe('le branchement', () => {
  const racine = join(process.cwd(), 'src', 'app');

  it('passe avant l authentification, pour qu une lecture relue y repasse', () => {
    const config = readFileSync(join(racine, 'configuration-application.ts'), 'utf8');
    expect(config).toContain('withInterceptors([miseAJourInterceptor, authInterceptor])');
  });

  it('nginx repond le meme message, en 502, pour son propre 502 seulement', () => {
    const nginx = readFileSync(join(process.cwd(), 'nginx.conf'), 'utf8');
    expect(nginx).toContain('error_page 502 @mise_a_jour;');
    expect(nginx).toContain(`return 502 '${JSON.stringify(NGINX)}';`);
    expect(nginx).not.toMatch(/proxy_intercept_errors\s+on/);
  });
});
