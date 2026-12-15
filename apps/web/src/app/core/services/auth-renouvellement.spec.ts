// Le renouvellement de session sans session (2026-12-15).
//
// Le serveur repond 200 « authenticated: false » a un visiteur sans session,
// pour ne plus mettre de ligne rouge dans sa console. L'ecran doit le lire
// comme un echec, comme avant :
//   - au demarrage, le profil n'est pas demande ;
//   - une session perdue en cours de route deconnecte toujours.
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { switchMap } from 'rxjs';

import { AuthService } from './auth.service';
import { authInterceptor } from '../interceptors/auth.interceptor';

const finitPar = (chemin: string) => (r: { url: string }) => r.url.endsWith(chemin);
const PAS_DE_SESSION = { success: true, data: { authenticated: false } };
const SESSION_RENOUVELEE = { success: true, data: { authenticated: true } };

function monter() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  return {
    auth: TestBed.inject(AuthService),
    http: TestBed.inject(HttpClient),
    serveur: TestBed.inject(HttpTestingController),
  };
}

describe('renouveler la session', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('sans session : echec, et le profil n est pas demande', () => {
    const { auth, serveur } = monter();
    let erreur: HttpErrorResponse | undefined;
    auth.refreshToken().pipe(switchMap(() => auth.fetchCurrentUser()))
      .subscribe({ error: (e: HttpErrorResponse) => (erreur = e) });

    serveur.expectOne(finitPar('/auth/refresh')).flush(PAS_DE_SESSION);

    expect(erreur?.status).toBe(401);
    serveur.expectNone(finitPar('/auth/me'));
  });

  it('avec une session : le profil est demande', () => {
    const { auth, serveur } = monter();
    auth.refreshToken().pipe(switchMap(() => auth.fetchCurrentUser())).subscribe({ error: () => undefined });

    serveur.expectOne(finitPar('/auth/refresh')).flush(SESSION_RENOUVELEE);

    const profil: TestRequest = serveur.expectOne(finitPar('/auth/me'));
    profil.flush({ success: true, data: { id: 'u1', role: 'PATIENT' } });
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('une session perdue en cours de route deconnecte toujours', () => {
    const { auth, http, serveur } = monter();
    const deconnecter = vi.spyOn(auth, 'logout').mockImplementation(() => undefined);
    let erreur: HttpErrorResponse | undefined;
    http.get('/api/v1/dossiers').subscribe({ error: (e: HttpErrorResponse) => (erreur = e) });

    serveur.expectOne('/api/v1/dossiers').flush({}, { status: 401, statusText: 'Unauthorized' });
    serveur.expectOne(finitPar('/auth/refresh')).flush(PAS_DE_SESSION);

    expect(deconnecter).toHaveBeenCalledTimes(1);
    expect(erreur?.status).toBe(401);
    serveur.expectNone('/api/v1/dossiers');
  });

  it('une session renouvelee rejoue la requete', () => {
    const { http, serveur } = monter();
    let valeur: unknown;
    http.get('/api/v1/dossiers').subscribe((v) => (valeur = v));

    serveur.expectOne('/api/v1/dossiers').flush({}, { status: 401, statusText: 'Unauthorized' });
    serveur.expectOne(finitPar('/auth/refresh')).flush(SESSION_RENOUVELEE);
    serveur.expectOne('/api/v1/dossiers').flush({ ok: true });

    expect(valeur).toEqual({ ok: true });
  });
});
