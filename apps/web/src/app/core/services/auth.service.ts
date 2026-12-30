// core/services/auth.service.ts
import { Injectable, inject, signal, computed } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { tap, map, switchMap } from 'rxjs/operators';
import { ApiService } from './api.service';
import { User, LoginPayload, RegisterPayload } from '../models/user.model';
import { exigeCodeApplication } from '@baobaoheath/shared-types';
import type {
  CodeResetVerifie, CodesSecoursView, EtatCodeApplicationView, PreparationCodeApplicationView, DemandeChangementTelephoneView, DemandeResetReponse, ModifierPreferencesNotificationDto,
  OtpLoginChallenge, PaletteStructure, PreferencesNotificationView, SessionAppareilView,
} from '@baobaoheath/shared-types';
import { ApiResponse } from '../models/api.model';

interface BackendAckResponse {
  success: boolean;
  data: { authenticated: boolean; };
}

export interface IdentiteGoogle { prenom: string; nom: string; email: string; }

export interface InscriptionGooglePayload {
  telephone: string;
  prenom: string;
  nom: string;
  dateNaissance: string;
  sexe: 'M' | 'F';
  prefecture: string;
}

interface BackendMeResponse {
  success: boolean;
  data: User;
}

// POST /auth/login renvoie soit une session ouverte, soit un defi OTP.
// La forme du defi vient de shared-types : elle porte `devOtp`, que l'API
// renseigne en developpement quand l'envoi de l'email echoue.
interface BackendLoginResponse {
  success: boolean;
  data: Partial<OtpLoginChallenge> & { authenticated?: boolean };
}

/** Le jeton de la case « Je ne suis pas un robot », s'il y en a un, en en-tete. */
function enteteRecaptcha(jeton?: string | null): Record<string, string> | undefined {
  return jeton ? { 'X-Recaptcha': jeton } : undefined;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private api    = inject(ApiService);
  private router = inject(Router);

  // Access/refresh/CSRF tokens all live in cookies (httpOnly for the first two) — never touched from JS.
  // User profile in localStorage for fast re-render; refreshed on every token refresh
  private _currentUser = signal<User | null>(this.loadUserFromStorage());

  currentUser           = this._currentUser.asReadonly();
  isAuthenticated       = computed(() => !!this._currentUser());
  userRole              = computed(() => this._currentUser()?.role ?? null);
  doitChangerMotDePasse = computed(() => this._currentUser()?.doitChangerMotDePasse ?? false);
  /**
   * S1d : un compte du back-office sans code d'application. Il ne voit que la
   * mise en place ; l'API lui refuse tout le reste (CODE_APPLICATION_REQUIS).
   */
  codeApplicationAMettreEnPlace = computed(() => {
    const u = this._currentUser();
    // 2026-12-28 : l'API dit si c'est exige (admin de structure, selon le super admin).
    return !!u && (u.codeApplicationExige ?? exigeCodeApplication(u.role)) && u.codeApplicationActif !== true;
  });

  login(payload: LoginPayload, jetonRecaptcha?: string | null): Observable<BackendLoginResponse['data']> {
    return this.api.post<BackendLoginResponse>('/auth/login', payload, enteteRecaptcha(jetonRecaptcha)).pipe(
      switchMap(response => {
        if (response.success && response.data.authenticated) {
          return this.fetchCurrentUser().pipe(map(() => response.data));
        }
        return of(response.data);
      })
    );
  }

  verifyOtp(email: string, code: string): Observable<User> {
    return this.api.post<BackendAckResponse>('/auth/verify-otp', { email, code }).pipe(
      switchMap(() => this.fetchCurrentUser())
    );
  }

  register(payload: RegisterPayload, jetonRecaptcha?: string | null): Observable<User> {
    return this.api.post<BackendAckResponse>('/auth/register', payload, enteteRecaptcha(jetonRecaptcha)).pipe(
      switchMap(() => this.fetchCurrentUser())
    );
  }

  logout() {
    this.api.post<void>('/auth/logout', {}).subscribe({
      complete: () => this.clearSession(),
      error:    () => this.clearSession()
    });
  }

  // Refresh uses the HttpOnly cookie automatically — response just confirms new cookies were issued.
  // 2026-12-15 : sans session, le serveur repond 200 « authenticated: false »
  // (plus de ligne rouge dans la console du visiteur). On le traite ici comme
  // un echec, comme avant : pas de lecture du profil au demarrage, et
  // l'intercepteur deconnecte toujours une session perdue.
  refreshToken(): Observable<BackendAckResponse> {
    return this.api.post<BackendAckResponse>('/auth/refresh', {}).pipe(
      map((reponse) => {
        if (reponse?.data?.authenticated === false) {
          throw new HttpErrorResponse({ status: 401, statusText: 'Unauthorized', url: '/auth/refresh', error: { success: false, message: 'Aucune session' } });
        }
        return reponse;
      }),
    );
  }

  fetchCurrentUser(): Observable<User> {
    return this.api.get<BackendMeResponse>('/auth/me').pipe(
      map(response => response.data),
      tap(user => {
        if (user?.id) {
          this._currentUser.set(user);
          localStorage.setItem('currentUser', JSON.stringify(user));
        }
      })
    );
  }

  // ── Connexion Google des patients (2026-12-30) ─────────────────────
  /** Ce que Google a donne, pour finir l'inscription (cookie de l'API, 30 minutes). */
  inscriptionGoogleDemandee(): Observable<IdentiteGoogle> {
    return this.api.get<ApiResponse<IdentiteGoogle>>('/auth/google/inscription').pipe(map((r) => r.data as IdentiteGoogle));
  }

  /** Cree le compte patient lie a Google ; la session est ouverte par l'API. */
  terminerInscriptionGoogle(dto: InscriptionGooglePayload): Observable<User> {
    return this.api.post<BackendAckResponse>('/auth/google/inscription', dto).pipe(switchMap(() => this.fetchCurrentUser()));
  }

  /** L'adresse de Google pour lier le compte du patient connecte. */
  lierGoogle(): Observable<string> {
    return this.api.post<ApiResponse<{ url: string }>>('/auth/google/liaison', {}).pipe(map((r) => r.data?.url ?? ''));
  }

  detacherGoogle(): Observable<User> {
    return this.api.delete<unknown>('/auth/google').pipe(switchMap(() => this.fetchCurrentUser()));
  }

  changerMotDePasse(dto: { ancienMotDePasse?: string; nouveauMotDePasse: string; }): Observable<unknown> {
    return this.api.put<unknown>('/auth/change-password', dto).pipe(
      tap(() => this.fetchCurrentUser().subscribe())
    );
  }

  /** Mot de passe oublie, etape 1 : un code a 6 chiffres part par courriel. */
  forgotPassword(email: string, jetonRecaptcha?: string | null): Observable<DemandeResetReponse> {
    return this.api.post<ApiResponse<DemandeResetReponse>>('/auth/forgot-password', { email }, enteteRecaptcha(jetonRecaptcha)).pipe(
      map((r) => r.data as DemandeResetReponse),
    );
  }

  /** Etape 2 : le bon code donne le jeton de l'etape 3 (choisir le mot de passe). */
  verifierCodeReset(email: string, code: string): Observable<CodeResetVerifie> {
    return this.api.post<ApiResponse<CodeResetVerifie>>('/auth/reset-password/verify-code', { email, code }).pipe(
      map((r) => r.data as CodeResetVerifie),
    );
  }

  resetPassword(token: string, nouveauMotDePasse: string): Observable<void> {
    return this.api.post<void>('/auth/reset-password', { token, nouveauMotDePasse });
  }

  /** P9 : mes notifications - les canaux choisis et la langue. */
  mesPreferencesNotification(): Observable<ApiResponse<PreferencesNotificationView>> {
    return this.api.get<ApiResponse<PreferencesNotificationView>>('/notifications/me/preferences');
  }

  modifierPreferencesNotification(dto: ModifierPreferencesNotificationDto): Observable<ApiResponse<PreferencesNotificationView>> {
    return this.api.put<ApiResponse<PreferencesNotificationView>>('/notifications/me/preferences', dto);
  }

  updateProfil(dto: { prenom?: string; nom?: string; email?: string; telephone?: string; photoUrl?: string; }): Observable<User> {
    return this.api.put<BackendMeResponse>('/auth/profile', dto).pipe(
      map(response => response.data),
      tap(user => {
        if (user?.id) {
          this._currentUser.set(user);
          localStorage.setItem('currentUser', JSON.stringify(user));
        }
      })
    );
  }

  /** Changement de numero, etape 1 : mot de passe actuel, code envoye au nouveau numero. */
  demanderChangementTelephone(nouveauTelephone: string, motDePasse: string): Observable<DemandeChangementTelephoneView> {
    return this.api.post<{ success: boolean; data: DemandeChangementTelephoneView }>(
      '/auth/telephone/demande', { nouveauTelephone, motDePasse },
    ).pipe(map(response => response.data));
  }

  /** Etape 2 : le code recu ; le compte a jour remplace l'ancien. */
  confirmerChangementTelephone(code: string): Observable<User> {
    return this.api.post<BackendMeResponse>('/auth/telephone/confirmer', { code }).pipe(
      map(response => response.data),
      tap(user => {
        if (user?.id) {
          this._currentUser.set(user);
          localStorage.setItem('currentUser', JSON.stringify(user));
        }
      })
    );
  }

  /** S1d : l'etat du code d'application (back-office). */
  etatCodeApplication(): Observable<EtatCodeApplicationView> {
    return this.api.get<ApiResponse<EtatCodeApplicationView>>('/auth/code-application').pipe(
      map((r) => r.data as EtatCodeApplicationView),
    );
  }

  /** Une cle neuve : le lien du QR code et la cle en texte. */
  preparerCodeApplication(): Observable<PreparationCodeApplicationView> {
    return this.api.post<ApiResponse<PreparationCodeApplicationView>>('/auth/code-application/preparer', {}).pipe(
      map((r) => r.data as PreparationCodeApplicationView),
    );
  }

  /** Le premier code de l'application ; rend les codes de secours, une seule fois. */
  activerCodeApplication(code: string): Observable<CodesSecoursView> {
    return this.api.post<ApiResponse<CodesSecoursView>>('/auth/code-application/activer', { code }).pipe(
      map((r) => r.data as CodesSecoursView),
    );
  }

  /** De nouveaux codes de secours ; les anciens ne valent plus. */
  regenererCodesSecours(code: string): Observable<CodesSecoursView> {
    return this.api.post<ApiResponse<CodesSecoursView>>('/auth/code-application/codes-secours', { code }).pipe(
      map((r) => r.data as CodesSecoursView),
    );
  }

  /**
   * La mise en place est finie (codes de secours notes) : le back-office
   * s'ouvre. Le profil est relu, pour que l'etat vienne du serveur.
   */
  terminerMiseEnPlaceCodeApplication(): Observable<User> {
    return this.fetchCurrentUser();
  }

  /** S1c : les sessions ouvertes du compte, celle de cet appareil marquee. */
  mesSessions(): Observable<SessionAppareilView[]> {
    return this.api.get<ApiResponse<SessionAppareilView[]>>('/auth/sessions').pipe(
      map((r) => r.data ?? []),
    );
  }

  /** Deconnecter un autre appareil. */
  fermerSession(id: string): Observable<unknown> {
    return this.api.delete<unknown>(`/auth/sessions/${encodeURIComponent(id)}`);
  }

  /** Deconnecter tous les appareils sauf celui-ci. */
  fermerLesAutresSessions(): Observable<unknown> {
    return this.api.post<unknown>('/auth/sessions/fermer-les-autres', {});
  }

  uploadAvatar(file: File): Observable<{ url: string }> {
    const formData = new FormData();
    formData.append('photo', file);
    return this.api.post<{ success: boolean; data: { url: string }; }>('/uploads/avatar', formData).pipe(
      map(response => response.data)
    );
  }

  /**
   * La palette de sa structure vient de changer (son responsable l'a choisie) :
   * le profil garde en memoire la suit, pour qu'un rechargement ne revienne
   * pas a l'ancienne.
   */
  definirPaletteStructure(palette: PaletteStructure | null): void {
    const u = this._currentUser();
    if (!u) return;
    const maj = { ...u, paletteStructure: palette };
    this._currentUser.set(maj);
    localStorage.setItem('currentUser', JSON.stringify(maj));
  }

  /** Le logo de sa structure vient de changer : la barre laterale suit. */
  definirLogoStructure(logoUrl: string): void {
    const u = this._currentUser();
    if (!u?.structure) return;
    const maj = { ...u, structure: { ...u.structure, logoUrl } };
    this._currentUser.set(maj);
    localStorage.setItem('currentUser', JSON.stringify(maj));
  }

  private clearSession() {
    this._currentUser.set(null);
    localStorage.removeItem('currentUser');
    this.router.navigate(['/auth/login']);
  }

  private loadUserFromStorage(): User | null {
    try {
      const raw = localStorage.getItem('currentUser');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
}
