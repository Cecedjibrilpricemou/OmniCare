// shared/components/assureur-layout/assureur-layout.component.ts
//
// L'espace de la compagnie d'assurance (addendum du 2026-09-28, point 5.2).
//
// **Trois ecrans, et aucun qui touche au soin.** La compagnie suit ses
// assures, ce qu'elle a pris en charge et ce qu'elle doit a chaque officine.
// Ce qu'on soigne ne la regarde pas : elle pourrait refuser un contrat
// dessus.
import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { CommonModule } from '@angular/common';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatListModule } from '@angular/material/list';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { AuthService } from '../../../core/services/auth.service';
import { ThemeService } from '../../services/theme.service';
import { LayoutService } from '../../services/layout.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { entreesParametres, parametresAssureur } from '../../../core/navigation/parametres-structure';
import { ProfilModalComponent } from '../profil-modal/profil-modal.component';
import { AvatarComponent } from '../avatar/avatar.component';
import { NotificationBellComponent } from '../notification-bell/notification-bell.component';
import { TopbarCrumbComponent } from '../topbar-crumb/topbar-crumb.component';
import { ConfirmDialogComponent, ConfirmDialogData } from '../confirm-dialog/confirm-dialog.component';
import { BrandComponent } from '../brand/brand.component';

import { PastilleMessagerieComponent } from '../pastille-messagerie/pastille-messagerie.component';
import { RetourParametresComponent } from '../retour-parametres/retour-parametres.component';

@Component({
  selector: 'app-assureur-layout',
  standalone: true,
  imports: [RetourParametresComponent, PastilleMessagerieComponent, BrandComponent, 
    CommonModule, RouterLink, RouterLinkActive, RouterOutlet, TranslatePipe,
    ProfilModalComponent, AvatarComponent, NotificationBellComponent, TopbarCrumbComponent,
    MatSidenavModule, MatToolbarModule, MatListModule, MatIconModule,
    MatButtonModule, MatMenuModule, MatTooltipModule, MatDialogModule,
  ],
  templateUrl: './assureur-layout.component.html',
  styleUrl: './assureur-layout.component.scss'
})
export class AssureurLayoutComponent {
  private authService   = inject(AuthService);
  readonly themeService = inject(ThemeService);
  readonly layout        = inject(LayoutService);
  private i18nService   = inject(I18nService);
  private dialog        = inject(MatDialog);

  currentUser           = this.authService.currentUser;
  doitChangerMotDePasse = this.authService.doitChangerMotDePasse;
  sidebarOpen           = signal(false);
  showProfil            = signal(false);

  constructor(iconRegistry: MatIconRegistry) {
    // PrimeIcons est déjà embarqué localement : on l'expose comme font set
    // Material plutôt que d'ajouter Material Symbols (plusieurs Mo).
    iconRegistry.registerFontClassAlias('pi', 'pi');
  }

  /**
   * Sur mobile la barre s'ouvre par-dessus ; sur grand écran elle est ancrée,
   * et le même bouton la replie sur ses icônes. Un seul bouton, deux gestes
   * selon la place disponible.
   */
  toggleSidebar() {
    if (this.layout.estMobile()) this.sidebarOpen.update(v => !v);
    else this.layout.basculerRepli();
  }
  closeSidebar()   { this.sidebarOpen.set(false); }
  toggleTheme()    { this.themeService.toggle(); }
  toggleLang()     { this.i18nService.toggle(); }

  askLogout() {
    const data: ConfirmDialogData = {
      titre: this.i18nService.t('COMMON.LOGOUT_CONFIRM_TITLE'),
      texte: this.i18nService.t('COMMON.LOGOUT_CONFIRM_TEXT'),
      confirmer: this.i18nService.t('COMMON.LOGOUT'),
      annuler: this.i18nService.t('COMMON.CANCEL'),
      icone: 'pi-sign-out',
      danger: true,
    };
    this.dialog.open(ConfirmDialogComponent, { data, width: '380px', autoFocus: false })
      .afterClosed().subscribe(confirme => { if (confirme) this.authService.logout(); });
  }

  getInitiales(): string {
    const u = this.currentUser();
    if (!u) return '??';
    return `${u.prenom?.charAt(0) ?? ''}${u.nom?.charAt(0) ?? ''}`.toUpperCase();
  }

  navItems = [
    { labelKey: 'ASSUREUR.NAV_TABLEAU',     icon: 'pi-chart-bar',  route: '/assureur/tableau-de-bord' },
    { labelKey: 'ASSUREUR.NAV_ASSURES',     icon: 'pi-users',      route: '/assureur/assures' },
    { labelKey: 'ASSUREUR.NAV_CONTRATS',    icon: 'pi-briefcase',  route: '/assureur/contrats' },
    { labelKey: 'ASSUREUR.NAV_PRODUITS',    icon: 'pi-filter',     route: '/assureur/produits' },
    { labelKey: 'ASSUREUR.NAV_PHARMACIES',  icon: 'pi-building',   route: '/assureur/pharmacies' },
    { labelKey: 'MESSAGERIE.NAV', icon: 'pi-comments', route: '/assureur/messagerie' },
    { labelKey: 'BOITE_STRUCTURE.NAV', icon: 'pi-inbox', route: '/assureur/boite' },
    // Lot A (2026-12-15) : le profil et les couleurs, dans « Parametres ».
    { labelKey: 'PARAMETRES.NAV',           icon: 'pi-cog',        route: '/assureur/parametres' },
  ];

  /** Le fil d'Ariane : le menu, et les cartes des Parametres. */
  readonly entreesFil = [...this.navItems, ...entreesParametres(parametresAssureur())];
  /** Sur une page des Parametres, un lien y ramene (2026-12-15). */
  readonly routesParametres = entreesParametres(parametresAssureur()).map((e) => e.route);
}
