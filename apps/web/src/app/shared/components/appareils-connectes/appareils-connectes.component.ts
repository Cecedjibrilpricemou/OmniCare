// shared/components/appareils-connectes/appareils-connectes.component.ts
//
// Securite S1c (2026-12-06) : les appareils ou le compte est ouvert, dans
// « Mon profil », pour tous les comptes. La personne voit chaque session
// (navigateur, systeme, adresse IP, depuis quand) et peut en fermer une, ou
// toutes sauf celle-ci. Celle de cet appareil se ferme par « Se deconnecter ».
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import type { SessionAppareilView } from '@baobaoheath/shared-types';
import { AuthService } from '../../../core/services/auth.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { I18nService } from '../../services/i18n.service';

const SYSTEMES_MOBILES = ['Android', 'iOS'];

@Component({
  selector: 'app-appareils-connectes',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './appareils-connectes.component.html',
  styleUrl: './appareils-connectes.component.scss',
})
export class AppareilsConnectesComponent implements OnInit {
  private authService = inject(AuthService);
  private i18n = inject(I18nService);

  sessions = signal<SessionAppareilView[]>([]);
  chargement = signal(true);
  /** L'id de la session en cours de fermeture, ou « toutes ». */
  fermeture = signal<string | null>(null);
  succes = signal('');
  erreur = signal('');

  autres = computed(() => this.sessions().filter((s) => !s.courante));

  ngOnInit() {
    this.charger();
  }

  charger() {
    this.chargement.set(true);
    this.authService.mesSessions().subscribe({
      next: (sessions) => {
        this.chargement.set(false);
        // Cet appareil en tete, les autres du plus recent au plus ancien.
        this.sessions.set([...sessions].sort((a, b) => Number(b.courante) - Number(a.courante)));
      },
      error: (err) => {
        this.chargement.set(false);
        this.erreur.set(err?.error?.error ?? this.i18n.t('PROFIL_MODAL.APPAREILS_ERR'));
      },
    });
  }

  deconnecter(session: SessionAppareilView) {
    if (session.courante || this.fermeture()) return;
    this.fermeture.set(session.id);
    this.succes.set('');
    this.erreur.set('');
    this.authService.fermerSession(session.id).subscribe({
      next: () => {
        this.fermeture.set(null);
        this.sessions.update((liste) => liste.filter((s) => s.id !== session.id));
        this.succes.set(this.i18n.t('PROFIL_MODAL.APPAREILS_FERME'));
      },
      error: (err) => {
        this.fermeture.set(null);
        // Deja fermee ailleurs : la liste se remet a jour.
        if (err?.status === 404) this.charger();
        this.erreur.set(err?.error?.error ?? this.i18n.t('PROFIL_MODAL.APPAREILS_ERR'));
      },
    });
  }

  deconnecterLesAutres() {
    if (!this.autres().length || this.fermeture()) return;
    this.fermeture.set('toutes');
    this.succes.set('');
    this.erreur.set('');
    this.authService.fermerLesAutresSessions().subscribe({
      next: () => {
        this.fermeture.set(null);
        this.sessions.update((liste) => liste.filter((s) => s.courante));
        this.succes.set(this.i18n.t('PROFIL_MODAL.APPAREILS_TOUS_FERMES'));
      },
      error: (err) => {
        this.fermeture.set(null);
        this.erreur.set(err?.error?.error ?? this.i18n.t('PROFIL_MODAL.APPAREILS_ERR'));
      },
    });
  }

  /** « Chrome sur Android », « Firefox », « Appareil inconnu ». */
  libelle(s: SessionAppareilView): string {
    if (s.navigateur && s.systeme) {
      return this.i18n.t('PROFIL_MODAL.APPAREILS_SUR', { navigateur: s.navigateur, systeme: s.systeme });
    }
    return s.navigateur ?? s.systeme ?? this.i18n.t('PROFIL_MODAL.APPAREILS_INCONNU');
  }

  icone(s: SessionAppareilView): string {
    return s.systeme && SYSTEMES_MOBILES.includes(s.systeme) ? 'pi pi-mobile' : 'pi pi-desktop';
  }

  date(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat(this.i18n.lang() === 'en' ? 'en-GB' : 'fr-FR', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(d);
  }
}
