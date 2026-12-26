import { Component, inject, signal, viewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { EnvoyerMessageContactDto } from '@baobaoheath/shared-types';
import { ApiService } from '../../../../core/services/api.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { PlateformeService } from '../../../../shared/services/plateforme.service';
import { RecaptchaComponent } from '../../../../shared/components/recaptcha/recaptcha.component';

@Component({
  selector: 'app-contact',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, RecaptchaComponent],
  templateUrl: './contact.component.html',
  styleUrl: './contact.component.scss'
})
export class ContactComponent {
  readonly plateforme = inject(PlateformeService);
  private api = inject(ApiService);

  /** `site` est le champ piege : invisible, un humain le laisse vide. */
  formulaire = { nom: '', email: '', sujet: '', message: '', site: '' };

  /** La case « Je ne suis pas un robot » : son jeton, valable pour un seul envoi. */
  jetonRecaptcha = signal<string | null>(null);
  private recaptcha = viewChild(RecaptchaComponent);

  enCours = signal(false);
  envoye = signal(false);
  /** `null` : pas d'erreur ; vide : erreur sans message du serveur. */
  erreur = signal<string | null>(null);

  // Le message arrive dans la boite du super administrateur (« Messages de
  // contact »). Il ouvrait jusqu'ici le client de messagerie du visiteur, sans
  // rien transmettre a la plateforme. Le point d'entree public est limite
  // cote API : cinq messages par heure et par adresse, champs bornes.
  envoyer() {
    if (!this.peutEnvoyer) return;
    const { nom, email, sujet, message, site } = this.formulaire;
    const corps: EnvoyerMessageContactDto = {
      nom: nom.trim(),
      email: email.trim(),
      message: message.trim(),
      ...(sujet.trim() ? { sujet: sujet.trim() } : {}),
      ...(site ? { site } : {}),
    };
    this.enCours.set(true);
    this.erreur.set(null);
    this.envoye.set(false);
    const jeton = this.jetonRecaptcha();
    this.jetonRecaptcha.set(null);
    this.api.post('/contact', corps, jeton ? { 'X-Recaptcha': jeton } : undefined).subscribe({
      next: () => {
        this.enCours.set(false);
        this.recaptcha()?.reinitialiser();
        this.envoye.set(true);
        this.formulaire = { nom: '', email: '', sujet: '', message: '', site: '' };
      },
      error: (err: { error?: { error?: string } }) => {
        this.enCours.set(false);
        this.recaptcha()?.reinitialiser();
        this.erreur.set(err?.error?.error ?? '');
      },
    });
  }

  /** Les memes bornes que l'API : un nom, une adresse, dix caracteres de message. */
  get peutEnvoyer(): boolean {
    const f = this.formulaire;
    return !this.enCours()
      && f.nom.trim().length >= 2
      && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())
      && f.message.trim().length >= 10
      && (!this.plateforme.recaptchaCleSite() || !!this.jetonRecaptcha());
  }

  /** Le visiteur a commence a ecrire : on peut lui dire ce qui manque. */
  get commence(): boolean {
    const f = this.formulaire;
    return (f.nom + f.email + f.message).trim().length > 0;
  }
}
