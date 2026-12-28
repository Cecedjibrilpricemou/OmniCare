// shared/components/hopital-layout/hopital-layout.component.ts
// Espace Â« Accueil hopital Â» (role AGENT_ACCUEIL) : admission, episodes de
// soins, demandes d'analyse. Meme coquille que les autres espaces.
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
import { PermissionsService } from '../../../core/services/permissions.service';
import type { CodePermission } from '@baobaoheath/shared-types';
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

@Component({
  selector: 'app-hopital-layout',
  standalone: true,
  imports: [
    RetourParametresComponent,
    BrandComponent, CommonModule, RouterOutlet, TranslatePipe,
    ProfilModalComponent, AvatarComponent, NotificationBellComponent, TopbarCrumbComponent,
    MatSidenavModule, MatToolbarModule, MatListModule, MatIconModule,
    MatButtonModule, MatMenuModule, MatTooltipModule, MatDialogModule, NavRubriquesComponent,
    MiseEnPlaceCodeApplicationComponent,
  ],
  templateUrl: './hopital-layout.component.html',
  styleUrl: './hopital-layout.component.scss'
})
export class HopitalLayoutComponent {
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
  /** Les metiers de l'etablissement (2026-12-04) : ce que le compte peut faire. */
  private readonly permissions = inject(PermissionsService);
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
  readonly racineFil = computed(() => (this.estDirecteur() ? 'ADMIN_STRUCTURE.ROLE' : 'HOPITAL.ROLE'));

  constructor(iconRegistry: MatIconRegistry) {
    // Les metiers de l etablissement (2026-12-04) : ce que le compte peut faire.
    this.permissions.charger();
    iconRegistry.registerFontClassAlias('pi', 'pi');
    if (this.estDirecteur()) this.directeur.structure().subscribe((s) => this.structure.set(s));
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

  /**
   * Les alertes de valeurs critiques ne concernent plus l'agent d'accueil :
   * depuis l'addendum du 2026-09-28 il ne prescrit plus, donc aucune alerte ne
   * lui est destinÃ©e, et l'API lui a fermÃ© la lecture des rÃ©sultats. L'entrÃ©e
   * reste pour l'administrateur de structure, vers qui les escalades partent.
   */
  readonly navItems = computed(() => {
    // Lot M-b (2026-12-05) : les pages que l'administrateur a deleguees a son metier.
    this.permissions.permissions();
    const delegations = [
      { labelKey: 'ADMIN_STRUCTURE.NAV_FINANCES', icon: 'pi-chart-line', route: '/hopital/finances', code: 'GESTION_FINANCES' as CodePermission },
      { labelKey: 'ADMIN_STRUCTURE.NAV_TARIFS', icon: 'pi-wallet', route: '/hopital/tarifs', code: 'GESTION_TARIFS' as CodePermission },
      // Lot A (2026-12-15) : les regles de caisse ont leur page, deleguee avec les tarifs.
      { labelKey: 'PARAMETRES.CARTE_REGLES_CAISSE', icon: 'pi-money-bill', route: '/hopital/regles-caisse', code: 'GESTION_TARIFS' as CodePermission },
      { labelKey: 'ADMIN_STRUCTURE.NAV_CHAMBRES', icon: 'pi-th-large', route: '/hopital/chambres', code: 'GESTION_CHAMBRES' as CodePermission },
      { labelKey: 'ADMIN_STRUCTURE.NAV_STOCK', icon: 'pi-box', route: '/hopital/stock', code: 'GESTION_STOCK' as CodePermission },
      { labelKey: 'BOITE_STRUCTURE.NAV', icon: 'pi-inbox', route: '/hopital/boite', code: 'BOITE_STRUCTURE' as CodePermission },
    ].filter((d) => this.permissions.aLaDelegation(d.code)).map(({ code: _code, ...item }) => item);
    // Le caissier : sa caisse, et rien d'autre (2026-12-02) - plus ce qui lui est delegue.
    if (this.currentUser()?.role === 'CAISSIER') {
      // Lot 7b : il valide aussi les sorties d'hospitalisation.
      return [{ labelKey: 'HOPITAL.NAV_CAISSE', icon: 'pi-wallet', route: '/hopital/caisse' }, { labelKey: 'HOPITAL.NAV_HOSPITALISATIONS', icon: 'pi-building', route: '/hopital/hospitalisations' }, { labelKey: 'MESSAGERIE.NAV', icon: 'pi-comments', route: '/hopital/messagerie' }, ...delegations];
    }
    // Les metiers de l'etablissement (2026-12-04) : on cache ce que le metier retire.
    const p = this.permissions;
    p.permissions();
    const items = [
      { labelKey: 'HOPITAL.NAV_DASHBOARD', icon: 'pi-th-large',  route: '/hopital/tableau-de-bord' },
      { labelKey: 'HOPITAL.NAV_ADMISSION', icon: 'pi-user-plus', route: '/hopital/admission' },
      { labelKey: 'HOPITAL.NAV_EPISODES',  icon: 'pi-folder',    route: '/hopital/episodes' },
      { labelKey: 'HOPITAL.NAV_PLAN_LITS', icon: 'pi-table',     route: '/hopital/plan-lits' },
      { labelKey: 'HOPITAL.NAV_HOSPITALISATIONS', icon: 'pi-building', route: '/hopital/hospitalisations' },
      { labelKey: 'HOPITAL.NAV_PRESENCES', icon: 'pi-user-edit', route: '/hopital/presences' },
      { labelKey: 'HOPITAL.NAV_DEMANDES',  icon: 'pi-directions', route: '/hopital/demandes' },
      // Lot T2 (2026-12-11) : les consultations en ligne, a cote des demandes.
      { labelKey: 'HOPITAL.NAV_TELECONSULTATIONS', icon: 'pi-video', route: '/hopital/teleconsultations' },
      { labelKey: 'HOPITAL.NAV_IDENTITES', icon: 'pi-id-card',   route: '/hopital/identites' },
      // Lot O1 (2026-12-05) : les demandes d'analyses recues, a confier a un laborantin.
      { labelKey: 'HOPITAL.NAV_ANALYSES_RECUES', icon: 'pi-microchip', route: '/hopital/laboratoire/demandes' },
      // L'accueil peut tenir la caisse, si la clinique la lui confie.
      { labelKey: 'HOPITAL.NAV_CAISSE',    icon: 'pi-wallet',    route: '/hopital/caisse' },
    ];
    if (this.currentUser()?.role !== 'AGENT_ACCUEIL') {
      items.push({ labelKey: 'HOPITAL.NAV_ALERTES', icon: 'pi-bell', route: '/hopital/alertes' });
    }
    const exige: Record<string, CodePermission> = {
      '/hopital/admission': 'ACCUEIL_ADMISSION',
      '/hopital/demandes': 'ACCUEIL_RENDEZ_VOUS',
      '/hopital/teleconsultations': 'ACCUEIL_RENDEZ_VOUS',
      '/hopital/presences': 'ACCUEIL_RENDEZ_VOUS',
      '/hopital/caisse': 'CAISSE_ENCAISSER',
      '/hopital/plan-lits': 'LITS_VOIR',
      '/hopital/laboratoire/demandes': 'ACCUEIL_LABO',
    };
    // La messagerie interne (2026-12-05).
    items.push({ labelKey: 'MESSAGERIE.NAV', icon: 'pi-comments', route: '/hopital/messagerie' });
    // L'accueil d'un laboratoire (2026-12-05) : ni admission, ni visites, ni
    // lits, ni rendez-vous de medecin. Il recoit les demandes d'analyses.
    const horsLaboratoire = new Set(['/hopital/admission', '/hopital/episodes', '/hopital/plan-lits', '/hopital/hospitalisations', '/hopital/presences', '/hopital/demandes', '/hopital/teleconsultations']);
    const laboratoire = p.typeStructure() === 'LABORATOIRE';
    return [
      ...items
        .filter((i) => !laboratoire || !horsLaboratoire.has(i.route))
        .filter((i) => !exige[i.route] || p.peut(exige[i.route]!)),
      ...delegations,
    ];
  });
}
