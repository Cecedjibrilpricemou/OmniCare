// shared/components/code-application/code-application-profil.component.ts
//
// Securite S1d : l'onglet « Code d'application » de « Mon profil », pour le
// back-office. L'etat, les codes de secours qui restent, et de nouveaux codes
// contre le code de l'application. On ne le desactive pas soi-meme : seul un
// super admin le reinitialise (telephone perdu).
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { EtatCodeApplicationView } from '@baobaoheath/shared-types';
import { AuthService } from '../../../core/services/auth.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { I18nService } from '../../services/i18n.service';
import { CodesSecoursComponent } from './codes-secours.component';

@Component({
  selector: 'app-code-application-profil',
  standalone: true,
  imports: [FormsModule, MatFormFieldModule, MatInputModule, TranslatePipe, CodesSecoursComponent],
  templateUrl: './code-application-profil.component.html',
  styleUrl: './code-application.scss',
})
export class CodeApplicationProfilComponent implements OnInit {
  private authService = inject(AuthService);
  private i18n = inject(I18nService);

  etat = signal<EtatCodeApplicationView | null>(null);
  chargement = signal(true);
  erreur = signal('');
  /** Le formulaire des nouveaux codes de secours est ouvert. */
  regeneration = signal(false);
  code = signal('');
  enCours = signal(false);
  nouveauxCodes = signal<string[]>([]);

  peutRegenerer = computed(() => !this.enCours() && /^\d{6}$/.test(this.code().trim()));
  peu = computed(() => (this.etat()?.codesSecoursRestants ?? 0) <= 3);

  ngOnInit() {
    this.charger();
  }

  charger() {
    this.chargement.set(true);
    this.authService.etatCodeApplication().subscribe({
      next: (etat) => { this.chargement.set(false); this.etat.set(etat); },
      error: (err) => {
        this.chargement.set(false);
        this.erreur.set(err?.error?.error ?? this.i18n.t('CODE_APP.ERR'));
      },
    });
  }

  ouvrirRegeneration() {
    this.code.set('');
    this.erreur.set('');
    this.nouveauxCodes.set([]);
    this.regeneration.set(true);
  }

  regenerer() {
    if (!this.peutRegenerer()) return;
    this.enCours.set(true);
    this.erreur.set('');
    this.authService.regenererCodesSecours(this.code().trim()).subscribe({
      next: ({ codes }) => {
        this.enCours.set(false);
        this.regeneration.set(false);
        this.code.set('');
        this.nouveauxCodes.set(codes);
        this.etat.update((e) => (e ? { ...e, codesSecoursRestants: codes.length } : e));
      },
      error: (err) => {
        this.enCours.set(false);
        this.code.set('');
        this.erreur.set(err?.error?.error ?? this.i18n.t('CODE_APP.ERR'));
      },
    });
  }

  date(iso: string | null): string {
    if (!iso) return '';
    return new Intl.DateTimeFormat(this.i18n.lang() === 'en' ? 'en-GB' : 'fr-FR', {
      day: 'numeric', month: 'long', year: 'numeric',
    }).format(new Date(iso));
  }
}
