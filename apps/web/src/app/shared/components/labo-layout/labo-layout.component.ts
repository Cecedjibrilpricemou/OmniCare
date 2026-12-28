// shared/components/labo-layout/labo-layout.component.ts
// Espace « Laboratoire » (role TECHNICIEN_LABO) : file des
// demandes, prelevements, resultats, validation. Meme coquille que les autres espaces.
import { Component, computed, inject, signal } from '@angular/core';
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
import { DirecteurService, type StructureDuDirecteur } from '../../../core/services/directeur.service';
import { espaceDuDirecteur, rubriquesDirecteur, type RubriqueNav } from '../../../core/navigation/menu-directeur';
import { RetourParametresComponent } from '../retour-parametres/retour-parametres.component';
import { entreesParametres, parametresDirecteur } from '../../../core/navigation/parametres-structure';
import { NavRubriquesComponent } from '../nav-rubriques/nav-rubriques.component';
import { MiseEnPlaceCodeApplicationComponent } from '../code-application/mise-en-place-code-application.component';
import { OfflineQueueService } from '../../../core/services/offline-queue.service';

@Component({
  selector: 'app-labo-layout',
  standalone: true,
  imports: [
    RetourParametresComponent,
    BrandComponent, CommonModule, RouterOutlet, TranslatePipe,
    ProfilModalComponent, AvatarComponent, NotificationBellComponent, TopbarCrumbComponent,
    MatSidenavModule, MatToolbarModule, MatListModule, MatIconModule,
    MatButtonModule, MatMenuModule, MatTooltipModule, MatDialogModule, NavRubriquesComponent,
    MiseEnPlaceCodeApplicationComponent,
  ],
  templateUrl: './labo-layout.component.html',
  styleUrl: './labo-layout.component.scss'
})
export class LaboLayoutComponent {
  private authService   = inject(AuthService);
  codeApplicationAMettreEnPlace = this.authService.codeApplicationAMettreEnPlace;
  readonly themeService = inject(ThemeService);
  readonly layout       = inject(LayoutService);
  private i18nService   = inject(I18nService);
  private dialog        = inject(MatDialog);

  currentUser           = this.authService.currentUser;
  doitChangerMotDePasse = this.authService.doitChangerMotDePasse;
  sidebarOpen           = signal(false);
  showProfil            = signal(false);


  // ── Le directeur, dans cet espace ─────────────────────────────────
  // Comme le titulaire d'une officine : il travaille dans l'espace de son
  // etablissement et y voit en plus les menus de gestion. Le personnel garde
  // son menu d'un seul tenant.
  private readonly directeur = inject(DirecteurService);
  readonly estDirecteur = computed(() => this.currentUser()?.role === 'ADMIN_STRUCTURE');
  private readonly structure = signal<StructureDuDirecteur | null>(null);
  /** La structure n'a pas pu etre lue : le menu du directeur le dit. */
  readonly menuIllisible = computed(() => this.structure()?.illisible === true);
  readonly rubriques = computed<RubriqueNav[]>(() => this.estDirecteur()
    ? rubriquesDirecteur(this.structure()?.type ?? null, this.structure()?.hospitaliere === true)
    : [{ titreKey: 'COMMON.NAVIGATION', items: this.navItems() }]);
  /**
   * Toutes les entrees a plat : le fil d'Ariane du haut de page les lit. Lot A
   * (2026-12-15) : avec les cartes des Parametres, qui ne sont plus au menu.
   */
  readonly entrees = computed(() => [...this.rubriques().flatMap((r) => r.items), ...this.pagesParametres()]);
  /** Les pages des cartes des Parametres : le directeur seul (2026-12-15). */
  readonly pagesParametres = computed(() => (this.estDirecteur()
    ? entreesParametres(parametresDirecteur(this.structure()?.type ?? null, this.structure()?.hospitaliere === true,
      this.authService.currentUser()?.codeApplicationPersonnelDisponible === true))
    : []));
  /** Sur une de ces pages, un lien ramene aux Parametres. */
  readonly routesParametres = computed(() => this.pagesParametres().map((e) => e.route));
  readonly cibleParametres = computed(() => `${espaceDuDirecteur(this.structure()?.type)}/parametres`);
  readonly racineFil = computed(() => (this.estDirecteur() ? 'ADMIN_STRUCTURE.ROLE' : 'LABO.ROLE'));

  // ── Les saisies faites sans reseau (EF-04-11, 2026-11-28) ──────────
  // Le laborantin seul : le directeur ne saisit pas de resultats, et la
  // synchronisation ne lui est pas ouverte.
  readonly offlineQueue = inject(OfflineQueueService);
  readonly estLaborantin = computed(() => this.currentUser()?.role === 'TECHNICIEN_LABO');

  constructor(iconRegistry: MatIconRegistry) {
    iconRegistry.registerFontClassAlias('pi', 'pi');
    if (this.estDirecteur()) this.directeur.structure().subscribe((s) => this.structure.set(s));
    // Arme l'envoi automatique, et l'envoi au retour du reseau.
    if (this.estLaborantin()) this.offlineQueue.chargerConfig();
  }

  envoyerMaintenant(): void {
    void this.offlineQueue.synchroniser();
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

  /** A1a (2026-12-16) : la caisse du laboratoire ; le caissier n'a qu'elle et la messagerie. */
  private readonly caisse = { labelKey: 'HOPITAL.NAV_CAISSE', icon: 'pi-wallet', route: '/laboratoire/caisse' };
  private readonly messagerie = { labelKey: 'MESSAGERIE.NAV', icon: 'pi-comments', route: '/laboratoire/messagerie' };
  readonly navItems = computed(() => (this.currentUser()?.role === 'CAISSIER'
    ? [this.caisse, this.messagerie]
    : [
      { labelKey: 'LABO.NAV_DASHBOARD', icon: 'pi-th-large', route: '/laboratoire/tableau-de-bord' },
      { labelKey: 'LABO.NAV_DEMANDES',  icon: 'pi-list',     route: '/laboratoire/demandes' },
      { labelKey: 'LABO.NAV_PLATEAU',   icon: 'pi-sliders-h', route: '/laboratoire/plateau-technique' },
      this.caisse,
      this.messagerie,
    ]));
}
