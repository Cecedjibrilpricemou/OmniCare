// shared/components/recaptcha/recaptcha.component.ts — la case « Je ne suis
// pas un robot » (Google reCAPTCHA v2).
//
// Sans cle de site (developpement, tests de parcours, cles pas encore
// creees), le composant n'affiche rien et le formulaire marche comme avant.
// Avec une cle, il charge le script de Google a la premiere case affichee,
// puis emet le jeton quand la personne coche, et `null` quand il expire (deux
// minutes) ou apres `reinitialiser()`. Un jeton ne sert qu'une fois : le
// formulaire reinitialise la case apres chaque envoi refuse.
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { PlateformeService } from '../../services/plateforme.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { chargerRecaptcha, type Grecaptcha } from './recaptcha-chargeur';

/** Au-dela, la case est jugee perdue : Google n'a pas fini de charger. */
export const DELAI_CHARGEMENT_MS = 15_000;

@Component({
  selector: 'app-recaptcha',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    @if (cleSite()) {
      <div class="bb-recaptcha" #zone></div>
      @if (echec()) {
        <p class="bb-recaptcha__echec" role="alert" data-role="recaptcha-echec">
          {{ 'AUTH.RECAPTCHA_ECHEC' | translate }}
          <button type="button" class="bb-recaptcha__recharger" (click)="recharger()">{{ 'AUTH.RECAPTCHA_RECHARGER' | translate }}</button>
        </p>
      }
    }
  `,
  styles: [`
    :host { display: block; }
    .bb-recaptcha { display: flex; justify-content: center; margin: 12px 0; min-height: 78px; }
    .bb-recaptcha__echec { margin: 0 0 12px; font-size: 0.875rem; text-align: center; color: var(--bb-text-muted, inherit); }
    .bb-recaptcha__recharger { margin-left: 6px; padding: 0; border: 0; background: none; color: var(--bb-primary, inherit); font: inherit; text-decoration: underline; cursor: pointer; }
  `],
})
export class RecaptchaComponent {
  private plateforme = inject(PlateformeService);
  private i18n = inject(I18nService);

  /** Le jeton de Google, ou `null` (pas encore coche, expire, reinitialise). */
  readonly jeton = output<string | null>();

  readonly cleSite = computed(() => this.plateforme.recaptchaCleSite());
  private zone = viewChild<ElementRef<HTMLElement>>('zone');
  private grecaptcha: Grecaptcha | null = null;
  private idWidget: number | null = null;
  private detruit = false;
  /** La case n'est pas apparue a temps (reseau lent, script bloque) : on propose de recharger. */
  readonly echec = signal(false);
  private minuterie: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.detruit = true;
      if (this.minuterie) clearTimeout(this.minuterie);
    });
    effect(() => {
      const cle = this.cleSite();
      const zone = this.zone()?.nativeElement;
      if (!cle || !zone || this.idWidget !== null) return;
      if (!this.minuterie) {
        this.minuterie = setTimeout(() => { if (this.idWidget === null) this.echec.set(true); }, DELAI_CHARGEMENT_MS);
      }
      void chargerRecaptcha(this.i18n.lang()).then((g) => {
        if (this.detruit || this.idWidget !== null || !zone.isConnected) return;
        this.grecaptcha = g;
        this.echec.set(false);
        this.idWidget = g.render(zone, {
          sitekey: cle,
          callback: (t: string) => this.jeton.emit(t),
          'expired-callback': () => this.jeton.emit(null),
          'error-callback': () => this.jeton.emit(null),
        });
      }).catch(() => this.echec.set(true));
    });
  }

  recharger(): void {
    location.reload();
  }

  /** Apres un envoi : la case est a recocher (un jeton ne sert qu'une fois). */
  reinitialiser(): void {
    if (this.detruit) return;
    if (this.grecaptcha && this.idWidget !== null) this.grecaptcha.reset(this.idWidget);
    this.jeton.emit(null);
  }
}
