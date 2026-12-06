// shared/components/changer-mot-de-passe — changer son propre mot de passe
// (2026-12-05), place dans la page « Profil de la structure ».
//
// Meme route et memes regles que la fenetre du profil personnel : l'ancien
// mot de passe, puis le nouveau deux fois. 6 caracteres pour un patient, 12
// pour tout autre compte ; le serveur reste celui qui decide. Les champs se
// vident apres l'envoi, reussi ou non : rien ne reste affiche.
import { longueurMinMotDePasse } from '@baobaoheath/shared-types';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { ToastrService } from 'ngx-toastr';

import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-changer-mot-de-passe',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, TranslatePipe],
  templateUrl: './changer-mot-de-passe.component.html',
  styleUrl: './changer-mot-de-passe.component.scss',
})
export class ChangerMotDePasseComponent {
  private auth = inject(AuthService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  readonly ancien = signal('');
  readonly nouveau = signal('');
  readonly confirmation = signal('');
  readonly voir = signal(false);
  readonly enCours = signal(false);
  /** L'erreur du formulaire, dite sous les champs. */
  readonly erreur = signal('');

  envoyer() {
    if (this.enCours()) return;
    const min = longueurMinMotDePasse(this.auth.currentUser()?.role);
    if (!this.ancien()) { this.erreur.set(this.i18n.t('PROFIL_MODAL.ERR_OLD_PWD_REQUIRED')); return; }
    if (this.nouveau().length < min) { this.erreur.set(this.i18n.t('PROFIL_MODAL.ERR_PWD_SHORT', { min })); return; }
    if (this.nouveau() !== this.confirmation()) { this.erreur.set(this.i18n.t('PROFIL_MODAL.ERR_PWD_MATCH')); return; }

    this.erreur.set('');
    this.enCours.set(true);
    this.auth.changerMotDePasse({ ancienMotDePasse: this.ancien(), nouveauMotDePasse: this.nouveau() }).subscribe({
      next: () => {
        this.enCours.set(false);
        this.vider();
        this.toastr.success(this.i18n.t('PROFIL_MODAL.SUCCESS_PWD_CHANGED'), this.i18n.t('COMMON.SUCCESS'));
      },
      error: (err: { error?: { error?: string } }) => {
        this.enCours.set(false);
        this.vider();
        this.erreur.set(err?.error?.error ?? this.i18n.t('PROFIL_MODAL.ERR_PWD_CHANGE'));
      },
    });
  }

  private vider() {
    this.ancien.set('');
    this.nouveau.set('');
    this.confirmation.set('');
    this.voir.set(false);
  }
}
