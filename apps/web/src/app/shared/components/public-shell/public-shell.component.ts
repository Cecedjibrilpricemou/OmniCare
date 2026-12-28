// shared/components/public-shell/public-shell.component.ts
// Cadre des pages publiques d'information (confidentialite, conditions,
// securite, professionnels, a propos) : navigation commune (PublicNav) et
// pied de page dans le langage de la page d'accueil, contenu projete entre
// les deux. Styles : styles/_public.scss.
import { lienConnexionPro } from '../../../core/espace/lien-espace-pro';
import { LIEN_EDITEUR } from '../../../core/services/referencement.service';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { TexteRicheComponent } from '../texte-riche/texte-riche.component';
import { BrandComponent } from '../brand/brand.component';
import { PublicNavComponent } from '../public-nav/public-nav.component';
import { PlateformeService } from '../../services/plateforme.service';

@Component({
  selector: 'app-public-shell',
  standalone: true,
  imports: [RouterLink, TranslatePipe, TexteRicheComponent, BrandComponent, PublicNavComponent],
  templateUrl: './public-shell.component.html',
})
export class PublicShellComponent {
  readonly plateforme = inject(PlateformeService);
  /** Au front-office, la connexion des professionnels est dans leur espace (V2). */
  readonly connexionPro = lienConnexionPro();
  readonly lienEditeur = LIEN_EDITEUR;
}
