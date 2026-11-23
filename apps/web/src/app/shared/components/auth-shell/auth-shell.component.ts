// shared/components/auth-shell/auth-shell.component.ts
// Coquille commune des pages d'authentification (connexion, inscription,
// mot de passe oublie, reinitialisation) : en-tete marque + theme/langue,
// formulaire projete. L'habillage depend de l'espace (textes-connexion.ts) :
// panneau de marque a droite (front-office, V1), fond de nuit a arc
// lumineux (espace pro en bleu, back-office en vert).
import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ThemeService } from '../../services/theme.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { BrandComponent } from '../brand/brand.component';
import { PlateformeService } from '../../services/plateforme.service';
import { ESPACE_APPLICATION } from '../../../core/espace/espace-application';
import { TEXTES_CONNEXION } from '../../../core/espace/textes-connexion';

@Component({
  selector: 'app-auth-shell',
  standalone: true,
  imports: [BrandComponent, RouterLink, TranslatePipe],
  templateUrl: './auth-shell.component.html',
  // Styles globaux : styles/_auth.scss (les pages y font aussi reference).
})
export class AuthShellComponent {
  readonly themeService = inject(ThemeService);
  /** La photo du panneau : celle du super-admin, sinon celle d'origine. */
  readonly plateforme   = inject(PlateformeService);
  private i18nService   = inject(I18nService);

  /** Cles i18n du message pose sous la photo. */
  titleKey = input('AUTH.VISUAL.TITLE');
  textKey  = input('AUTH.VISUAL.TEXT');
  /** Formulaire large (champs par deux) : inscription. */
  large = input(false);

  /**
   * V2 : le panneau dit dans quel espace on se trouve. L'espace pro et le
   * back-office ont le leur, quelle que soit la page ; le front-office et la
   * V1 gardent celui que la page demande (l'inscription a le sien).
   */
  private readonly textes = TEXTES_CONNEXION[inject(ESPACE_APPLICATION)];
  private readonly panneauPropre = this.textes.panneauTitre !== TEXTES_CONNEXION.v1.panneauTitre;
  readonly panneauTitre = computed(() => (this.panneauPropre ? this.textes.panneauTitre : this.titleKey()));
  readonly panneauTexte = computed(() => (this.panneauPropre ? this.textes.panneauTexte : this.textKey()));
  /** partage ou nuit : la classe `bb-auth--<habillage>` pose le reste. */
  readonly habillage = this.textes.habillage;
  /** `bb-auth--bleu` pour l'espace pro, `bb-auth--vert` ailleurs. */
  readonly classes = `bb-auth--${this.textes.habillage} bb-auth--${this.textes.teinte}`;
  readonly panneauIcone = this.textes.panneauIcone;
  readonly points = this.textes.panneauPoints;
  /** Une icone par point, dans le meme ordre. Decoratif : `aria-hidden` sur le panneau. */
  readonly icones = this.panneauPropre
    ? ['pi pi-th-large', 'pi pi-eye', 'pi pi-wifi']
    : ['pi pi-folder-open', 'pi pi-shield', 'pi pi-wifi'];

  toggleTheme() { this.themeService.toggle(); }
  toggleLang()  { this.i18nService.toggle(); }
}
