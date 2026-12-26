// shared/components/pharmacien-layout/pharmacien-layout.component.ts
import { computed, Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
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
import type { RoleOfficine } from '@baobaoheath/shared-types';
import { ThemeService } from '../../services/theme.service';
import { LayoutService } from '../../services/layout.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { ProfilModalComponent } from '../profil-modal/profil-modal.component';
import { AvatarComponent } from '../avatar/avatar.component';
import { NotificationBellComponent } from '../notification-bell/notification-bell.component';
import { TopbarCrumbComponent } from '../topbar-crumb/topbar-crumb.component';
import { ConfirmDialogComponent, ConfirmDialogData } from '../confirm-dialog/confirm-dialog.component';
import { BrandComponent } from '../brand/brand.component';

import { grouperMenu, PLAN_PHARMACIE } from '../../../core/navigation/menu-groupes';
import { entreesParametres, parametresPharmacie } from '../../../core/navigation/parametres-structure';
import { NavRubriquesComponent } from '../nav-rubriques/nav-rubriques.component';
import { RetourParametresComponent } from '../retour-parametres/retour-parametres.component';

@Component({
  selector: 'app-pharmacien-layout',
  standalone: true,
  imports: [RetourParametresComponent, BrandComponent, 
    CommonModule, RouterOutlet, TranslatePipe,
    ProfilModalComponent, AvatarComponent, NotificationBellComponent, TopbarCrumbComponent,
    MatSidenavModule, MatToolbarModule, MatListModule, MatIconModule,
    MatButtonModule, MatMenuModule, MatTooltipModule, MatDialogModule,
    NavRubriquesComponent,
  ],
  templateUrl: './pharmacien-layout.component.html',
  styleUrl: './pharmacien-layout.component.scss'
})
export class PharmacienLayoutComponent {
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

  private readonly allNavItems: {
    labelKey: string;
    icon: string;
    route: string;
    roles: RoleOfficine[];
  }[] = [
    { labelKey: 'PHARMACIEN.NAV_TABLEAU_DE_BORD', icon: 'pi-chart-bar', route: '/pharmacien/tableau-de-bord', roles: ['TITULAIRE', 'ADJOINT', 'PREPARATEUR', 'CAISSIER'] },
    { labelKey: 'PHARMACIEN.NAV_CAISSE', icon: 'pi-shopping-cart', route: '/pharmacien/caisse', roles: ['TITULAIRE', 'ADJOINT', 'PREPARATEUR', 'CAISSIER'] },
    // PH3 (2026-12-26) : le controle du soir des caisses, au titulaire.
    { labelKey: 'PHARMACIEN.NAV_CONTROLE_CAISSE', icon: 'pi-check-square', route: '/pharmacien/controle-caisse', roles: ['TITULAIRE'] },
    // R5 (2026-12-26) : ce que l'officine doit, depense et gagne ; le titulaire.
    { labelKey: 'PHARMACIEN.NAV_COMPTES', icon: 'pi-calculator', route: '/pharmacien/comptes', roles: ['TITULAIRE'] },
    { labelKey: 'PHARMACIEN.NAV_COMMANDES', icon: 'pi-inbox', route: '/pharmacien/commandes', roles: ['TITULAIRE', 'ADJOINT'] },
    { labelKey: 'PHARMACIEN.NAV_ORDONNANCES', icon: 'pi-file', route: '/pharmacien/ordonnances', roles: ['TITULAIRE', 'ADJOINT', 'PREPARATEUR'] },
    { labelKey: 'PHARMACIEN.NAV_STOCKS', icon: 'pi-box', route: '/pharmacien/stocks', roles: ['TITULAIRE', 'ADJOINT', 'PREPARATEUR', 'CAISSIER'] },
    // Ce qui se vend, ce qui rapporte, ce qui dort : il dit ce que gagne
    // l'officine, donc au titulaire et a l'adjoint, comme l'API.
    { labelKey: 'PHARMACIEN.NAV_PALMARES', icon: 'pi-trophy', route: '/pharmacien/palmares', roles: ['TITULAIRE', 'ADJOINT'] },
    // Demander l'ajout d'un medicament au catalogue national : le titulaire
    // et ses adjoints, comme l'API.
    { labelKey: 'PHARMACIEN.NAV_DEMANDES_PRODUIT', icon: 'pi-plus-circle', route: '/pharmacien/demandes-produits', roles: ['TITULAIRE', 'ADJOINT'] },
    // PH4 (2026-12-26) : les achats. L'adjoint prepare les commandes.
    { labelKey: 'PHARMACIEN.NAV_ACHATS', icon: 'pi-shopping-bag', route: '/pharmacien/achats', roles: ['TITULAIRE', 'ADJOINT'] },
    { labelKey: 'PHARMACIEN.NAV_APPROVISIONNEMENTS', icon: 'pi-truck', route: '/pharmacien/approvisionnements', roles: ['TITULAIRE'] },
    { labelKey: 'PHARMACIEN.NAV_PEREMPTIONS', icon: 'pi-clock', route: '/pharmacien/peremptions', roles: ['TITULAIRE', 'ADJOINT', 'PREPARATEUR'] },
    // PH2 (2026-12-26) : l'inventaire. Le titulaire valide ; l'equipe compte.
    { labelKey: 'PHARMACIEN.NAV_INVENTAIRE', icon: 'pi-clipboard', route: '/pharmacien/inventaire', roles: ['TITULAIRE', 'ADJOINT', 'PREPARATEUR'] },
    { labelKey: 'PHARMACIEN.NAV_AGENTS', icon: 'pi-users', route: '/pharmacien/agents', roles: ['TITULAIRE'] },
    // A2 (2026-12-26) : les gardes. Le titulaire les declare ; l'equipe les lit
    // pour renseigner au telephone.
    { labelKey: 'PHARMACIEN.NAV_GARDES', icon: 'pi-moon', route: '/pharmacien/gardes', roles: ['TITULAIRE', 'ADJOINT', 'PREPARATEUR'] },
    // La messagerie interne (2026-12-05) : toute l'equipe de l'officine.
    { labelKey: 'MESSAGERIE.NAV', icon: 'pi-comments', route: '/pharmacien/messagerie', roles: ['TITULAIRE', 'ADJOINT', 'PREPARATEUR', 'CAISSIER'] },
    // La boite de l'officine (messagerie, lot 3) : ce que le public lui ecrit ; le titulaire.
    { labelKey: 'BOITE_STRUCTURE.NAV', icon: 'pi-inbox', route: '/pharmacien/boite', roles: ['TITULAIRE'] },
    // Lot A (2026-12-15) : les reglages de l'officine, au titulaire seul -
    // profil, couleurs, horaires, position, heures des equipes, assurances,
    // connexions, dossier reglementaire. Ils sont dans « Parametres ».
    { labelKey: 'PARAMETRES.NAV', icon: 'pi-cog', route: '/pharmacien/parametres', roles: ['TITULAIRE'] },
  ];

  get navItems() {
    const role = this.currentUser()?.roleOfficine ?? 'ADJOINT';
    return this.allNavItems.filter(item => item.roles.includes(role));
  }

  /** Le fil d'Ariane : le menu, et pour le titulaire les cartes des Parametres (lot A). */
  get entreesFil() {
    return [...this.navItems, ...this.pagesParametres()];
  }

  /** Les pages des cartes des Parametres : le titulaire seul (2026-12-15). */
  readonly pagesParametres = computed(() =>
    (this.currentUser()?.roleOfficine === 'TITULAIRE' ? entreesParametres(parametresPharmacie()) : []));

  /** Sur une de ces pages, un lien ramene aux Parametres. */
  readonly routesParametres = computed(() => this.pagesParametres().map((e) => e.route));

  /** Le menu en rubriques depliantes (2026-12-05) : la meme liste, rangee. */
  readonly rubriques = computed(() => grouperMenu(this.navItems, PLAN_PHARMACIE));
}
