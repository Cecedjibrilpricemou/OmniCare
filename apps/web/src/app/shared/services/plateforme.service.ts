// shared/services/plateforme.service.ts
// Identite de la plateforme (nom, logo, coordonnees) : chargee une fois au
// demarrage depuis GET /parametres/publics, exposee en signaux. C'est la
// seule source du nom affiche — nulle part ailleurs il n'est ecrit en dur.
// Le super-admin la modifie depuis Parametres > Identite ; appliquer() met
// l'interface a jour sans rechargement.
import { Injectable, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Title } from '@angular/platform-browser';
import { catchError, firstValueFrom, of } from 'rxjs';
import type {
  EmplacementVisuel, IdentitePlateformeView, ParametresPublicsView, ParametresVisuelsView,
} from '@baobaoheath/shared-types';
import { ApiService } from '../../core/services/api.service';
import { urlMedia } from '../utils/url-media';
import { ImagePublique, imagePublique } from '../utils/visuels-publics';
import { I18nService } from './i18n.service';

/**
 * La derniere identite lue, gardee dans le navigateur. Une page ouverte
 * pendant que l'API redemarre (un deploiement) affichait « Plateforme »,
 * sans logo, jusqu'au rechargement : elle reprend maintenant la derniere
 * identite connue, et l'API est relancee en arriere-plan.
 */
const CLE_MEMOIRE = 'bb-plateforme';
/** Les relances apres un premier echec, sans jamais bloquer la page. */
export const RELANCES_MS = [3_000, 10_000, 30_000] as const;

/** Valeurs affichees tant que l'API n'a pas repondu (ou si elle est injoignable). */
export const IDENTITE_PAR_DEFAUT: IdentitePlateformeView = {
  nom: 'Plateforme',
  nomCourt: 'PLATEFORME',
  slogan: '',
  logoUrl: '',
  adresse: '',
  ville: '',
  pays: '',
  telephone: '',
  telephoneSupport: '',
  emailContact: '',
  emailSupport: '',
  emailExpediteur: '',
  siteWeb: '',
  facebook: '',
  whatsapp: '',
  copyright: '',
  devise: 'GNF',
};

@Injectable({ providedIn: 'root' })
export class PlateformeService {
  private api   = inject(ApiService);
  private title = inject(Title);
  private document = inject(DOCUMENT);
  private i18n = inject(I18nService);

  private identiteSignal = signal<IdentitePlateformeView>(IDENTITE_PAR_DEFAUT);
  /** Les images des pages publiques ; `null` tant que l'API n'a pas repondu. */
  private visuelsSignal = signal<ParametresVisuelsView | null>(null);
  readonly visuels = this.visuelsSignal.asReadonly();
  /** La cle de site Google reCAPTCHA ; `null` : pas de case « Je ne suis pas un robot ». */
  private recaptchaSignal = signal<string | null>(null);
  readonly recaptchaCleSite = this.recaptchaSignal.asReadonly();
  /** Le logo dont l'icone ronde est en preparation. */
  private logoOnglet = '';

  readonly identite = this.identiteSignal.asReadonly();
  readonly nom      = computed(() => this.identiteSignal().nom);
  readonly slogan   = computed(() => this.identiteSignal().slogan);
  /** Le logo a afficher : son chemin (/uploads/logos/...) resolu chez l'API. */
  readonly logoUrl  = computed(() => urlMedia(this.identiteSignal().logoUrl));
  readonly devise   = computed(() => this.identiteSignal().devise);
  readonly copyright = computed(() => this.identiteSignal().copyright);
  /** « Ville, Pays » ou l'adresse complete si elle est renseignee. */
  readonly adresseComplete = computed(() => {
    const i = this.identiteSignal();
    return [i.adresse, i.ville, i.pays].map((p) => p.trim()).filter(Boolean).join(', ');
  });
  readonly emailContact = computed(() => this.identiteSignal().emailContact);
  readonly telephone    = computed(() => this.identiteSignal().telephone);

  /**
   * Appele au demarrage (app.config) ; ne bloque jamais l'application si l'API
   * est absente. Un seul essai attendu : en cas d'echec, la derniere identite
   * connue s'affiche, et les relances se font en arriere-plan.
   */
  async charger(): Promise<void> {
    if (await this.essayer()) return;
    this.reprendreMemoire();
    this.relancer(0);
  }

  private async essayer(): Promise<boolean> {
    const reponse = await firstValueFrom(
      this.api.get<{ success: boolean; data: ParametresPublicsView }>('/parametres/publics')
        .pipe(catchError(() => of(null)))
    );
    if (!reponse?.data) return false;
    const { visuels, textes, recaptchaCleSite, ...identite } = reponse.data;
    this.appliquer(identite);
    this.recaptchaSignal.set(recaptchaCleSite ?? null);
    if (visuels) this.visuelsSignal.set(visuels);
    // Les textes changes par le super-admin (2026-12-12).
    if (textes) this.i18n.appliquerTextes(textes);
    this.memoriser(reponse.data);
    return true;
  }

  private relancer(rang: number): void {
    if (rang >= RELANCES_MS.length) return;
    setTimeout(() => {
      void this.essayer().then((ok) => { if (!ok) this.relancer(rang + 1); });
    }, RELANCES_MS[rang]);
  }

  /** Des donnees publiques seulement : nom, logo, coordonnees, images. */
  private memoriser(donnees: ParametresPublicsView): void {
    try { localStorage.setItem(CLE_MEMOIRE, JSON.stringify(donnees)); } catch { /* stockage indisponible */ }
  }

  private reprendreMemoire(): void {
    try {
      const brut = localStorage.getItem(CLE_MEMOIRE);
      if (!brut) return;
      const donnees = JSON.parse(brut) as Partial<ParametresPublicsView>;
      if (typeof donnees?.nom !== 'string' || typeof donnees.logoUrl !== 'string') return;
      const { visuels, textes, recaptchaCleSite, ...identite } = donnees as ParametresPublicsView;
      this.appliquer({ ...IDENTITE_PAR_DEFAUT, ...identite, copyright: identite.copyright ?? '' });
      if (typeof recaptchaCleSite === 'string') this.recaptchaSignal.set(recaptchaCleSite);
      if (visuels) this.visuelsSignal.set(visuels);
      if (textes?.fr && textes.en) this.i18n.appliquerTextes(textes);
    } catch { /* memoire illisible : on garde les valeurs de repli */ }
  }

  /**
   * L'image d'un emplacement des pages publiques : celle du super-admin,
   * sinon celle livree avec le site, sinon `null` (l'etape garde son icone).
   * Lue dans un gabarit, elle suit les changements sans rechargement.
   */
  image(emplacement: EmplacementVisuel): ImagePublique | null {
    return imagePublique(emplacement, this.visuelsSignal());
  }

  /** Apres un changement dans Parametres > Images : les pages suivent. */
  appliquerVisuels(visuels: ParametresVisuelsView): void {
    this.visuelsSignal.set(visuels);
  }

  /**
   * Met a jour l'identite en memoire (apres une sauvegarde depuis les
   * parametres). Les derives sont recalcules ici comme cote API, car la
   * sauvegarde renvoie les valeurs brutes (copyright vide = mention generee).
   */
  appliquer(identite: IdentitePlateformeView): void {
    const nom = identite.nom.trim() || IDENTITE_PAR_DEFAUT.nom;
    this.identiteSignal.set({
      ...IDENTITE_PAR_DEFAUT,
      ...identite,
      nom,
      copyright: identite.copyright.trim() || `© ${new Date().getFullYear()} ${nom} — Tous droits réservés`,
    });
    this.rafraichirOnglet();
  }

  private rafraichirOnglet(): void {
    const i = this.identiteSignal();
    // L'onglet est toujours celui de la plateforme, son nom et son logo, pour
    // tous les utilisateurs et dans tous les espaces (icone le 2026-11-30, nom
    // le 2026-12-02) : le nom et le logo d'une structure restent dans la page.
    // Sur une page publique du front-office, le titre de la page porte le nom
    // (referencement, 2026-12-28) : « Questions frequentes — OmniCare ».
    this.title.setTitle(this.titrePage ? this.titrePage(i.nom) : i.nom);
    this.appliquerIcones(urlMedia(i.logoUrl));
  }

  /** Le titre de la page publique ouverte, a partir du nom ; `null` : le nom seul. */
  private titrePage: ((nom: string) => string) | null = null;

  /**
   * Le titre d'une page publique (ReferencementService). Il suit le nom : un
   * changement dans Parametres > Identite le met a jour sans rechargement.
   */
  definirTitrePage(titre: ((nom: string) => string) | null): void {
    this.titrePage = titre;
    const nom = this.identiteSignal().nom;
    this.title.setTitle(titre ? titre(nom) : nom);
  }

  /**
   * L'icone de l'onglet et celle de l'ecran d'accueil (« ajouter a l'ecran
   * d'accueil ») suivent le logo televerse. Sans logo, l'onglet reprend le
   * favicon.ico d'index.html et l'icone d'accueil disparait.
   */
  private appliquerIcones(logo: string): void {
    const head = this.document.head;
    let favicon = head.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!favicon) {
      favicon = this.document.createElement('link');
      favicon.rel = 'icon';
      head.appendChild(favicon);
    }
    let accueil = head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');

    if (!logo) {
      this.logoOnglet = '';
      favicon.setAttribute('href', FAVICON_PAR_DEFAUT);
      favicon.type = 'image/x-icon';
      accueil?.remove();
      return;
    }
    // Le logo est un PNG (l'API reencode tout logo televerse) : le type
    // « image/x-icon » d'index.html ne lui correspond plus.
    favicon.removeAttribute('type');
    favicon.setAttribute('href', logo);
    // Le logo brut d'abord (rien n'attend), puis sa version ronde des qu'elle
    // est prete — si le logo n'a pas change entre-temps.
    this.logoOnglet = logo;
    void iconeRonde(logo, this.document).then((rond) => {
      if (rond && this.logoOnglet === logo) favicon!.setAttribute('href', rond);
    });
    if (!accueil) {
      accueil = this.document.createElement('link');
      accueil.rel = 'apple-touch-icon';
      head.appendChild(accueil);
    }
    accueil.setAttribute('href', logo);
  }
}

/** Le favicon livre avec l'application, pose par index.html. */
const FAVICON_PAR_DEFAUT = 'favicon.ico';

/**
 * L'icone de l'onglet, comme le logo dans la page (2026-12-01) : decoupee en
 * rond et agrandie pour remplir le cercle. Le fichier brut, carre et reduit
 * a 16 pixels, ne montrait plus la feuille du logo.
 *
 * Rend null si l'image ne se dessine pas (navigateur sans canvas, logo
 * servi sans autorisation CORS) : l'onglet garde alors le logo brut.
 */
export function iconeRonde(logo: string, doc: Document, taille = 64): Promise<string | null> {
  return new Promise((resoudre) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try {
        const canvas = doc.createElement('canvas');
        canvas.width = canvas.height = taille;
        const g = canvas.getContext('2d');
        if (!g || !image.width || !image.height) return resoudre(null);
        g.beginPath();
        g.arc(taille / 2, taille / 2, taille / 2, 0, Math.PI * 2);
        g.closePath();
        g.clip();
        // « cover » : le logo remplit le cercle, comme dans la page.
        const echelle = Math.max(taille / image.width, taille / image.height);
        const l = image.width * echelle;
        const h = image.height * echelle;
        g.drawImage(image, (taille - l) / 2, (taille - h) / 2, l, h);
        resoudre(canvas.toDataURL('image/png'));
      } catch {
        resoudre(null);
      }
    };
    image.onerror = () => resoudre(null);
    image.src = logo;
  });
}
