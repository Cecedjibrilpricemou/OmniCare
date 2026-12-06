// shared/components/code-application/mise-en-place-code-application.component.ts
//
// Securite S1d : la mise en place obligatoire du code d'application, pour
// super admin, admin national et admin regional. Elle remplace tout le
// back-office tant qu'elle n'est pas finie ; l'API refuse de toute facon le
// reste (CODE_APPLICATION_REQUIS).
//
// Trois etapes :
//   1. installer Google Authenticator ou Microsoft Authenticator, sans compte ;
//   2. scanner le QR code (ou recopier la cle), puis taper un code ;
//   3. noter les 10 codes de secours, montres une seule fois.
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import QRCode from 'qrcode';
import { AuthService } from '../../../core/services/auth.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { I18nService } from '../../services/i18n.service';
import { CodesSecoursComponent } from './codes-secours.component';

type Etape = 'installer' | 'scanner' | 'codes';

@Component({
  selector: 'app-mise-en-place-code-application',
  standalone: true,
  imports: [FormsModule, MatFormFieldModule, MatInputModule, TranslatePipe, CodesSecoursComponent],
  templateUrl: './mise-en-place-code-application.component.html',
  styleUrl: './code-application.scss',
})
export class MiseEnPlaceCodeApplicationComponent {
  private authService = inject(AuthService);
  private i18n = inject(I18nService);

  readonly utilisateur = this.authService.currentUser;
  etape = signal<Etape>('installer');
  enCours = signal(false);
  erreur = signal('');

  qrCode = signal('');
  cle = signal('');
  voirCle = signal(false);
  code = signal('');
  codesSecours = signal<string[]>([]);
  codesNotes = signal(false);

  peutVerifier = computed(() => !this.enCours() && /^\d{6}$/.test(this.code().trim()));

  /** Etape 1 -> 2 : une cle neuve, et son QR code dessine ici, dans le navigateur. */
  preparer() {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set('');
    this.authService.preparerCodeApplication().subscribe({
      next: async (prep) => {
        try {
          this.qrCode.set(await QRCode.toDataURL(prep.lienOtpauth, { width: 220, margin: 1, errorCorrectionLevel: 'M' }));
        } catch {
          // Sans QR code, la cle en texte reste possible.
          this.voirCle.set(true);
        }
        this.cle.set(prep.cle);
        this.code.set('');
        this.enCours.set(false);
        this.etape.set('scanner');
      },
      error: (err) => {
        this.enCours.set(false);
        this.erreur.set(err?.error?.error ?? this.i18n.t('CODE_APP.ERR'));
      },
    });
  }

  /** Etape 2 -> 3 : le premier code prouve que l'application lit la bonne cle. */
  verifier() {
    if (!this.peutVerifier()) return;
    this.enCours.set(true);
    this.erreur.set('');
    this.authService.activerCodeApplication(this.code().trim()).subscribe({
      next: ({ codes }) => {
        this.enCours.set(false);
        // La cle ne sert plus a l'ecran : elle n'y reste pas.
        this.qrCode.set('');
        this.cle.set('');
        this.codesSecours.set(codes);
        this.etape.set('codes');
      },
      error: (err) => {
        this.enCours.set(false);
        this.code.set('');
        this.erreur.set(err?.error?.error ?? this.i18n.t('CODE_APP.ERR'));
      },
    });
  }

  /** Les codes notes : le back-office s'ouvre (le profil relu dit que le code est actif). */
  terminer() {
    if (!this.codesNotes() || this.enCours()) return;
    this.enCours.set(true);
    this.authService.terminerMiseEnPlaceCodeApplication().subscribe({
      next: () => this.enCours.set(false),
      error: (err) => {
        this.enCours.set(false);
        this.erreur.set(err?.error?.error ?? this.i18n.t('CODE_APP.ERR'));
      },
    });
  }

  seDeconnecter() {
    this.authService.logout();
  }
}
