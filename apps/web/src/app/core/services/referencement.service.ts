// core/services/referencement.service.ts — ce que les moteurs de recherche
// lisent de chaque page du site public (2026-12-28).
//
// Sur une page publique (PAGES_PUBLIQUES_REFERENCEES) : son titre, sa
// description, l'aperçu des partages (WhatsApp, Facebook) et son adresse de
// reference. La page d'une pharmacie donne les siens une fois chargee.
//
// Partout ailleurs — espace patient, connexion, page d'un QR code, page
// introuvable — « noindex » : ces pages n'ont rien a faire dans Google.
//
// L'espace professionnel et le back-office ne sont pas concernes : leur
// index.html porte deja « noindex, nofollow », et rien ici ne le retire.
import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Meta } from '@angular/platform-browser';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { PAGES_PUBLIQUES_REFERENCEES } from '@baobaoheath/shared-types';
import { ESPACE_APPLICATION } from '../espace/espace-application';
import { I18nService } from '../../shared/services/i18n.service';
import { PlateformeService } from '../../shared/services/plateforme.service';

/**
 * La page de la plateforme chez son editeur. Le lien du pied de page du site
 * public : les deux sites se citent l'un l'autre, ce que Google prend en
 * compte pour les relier.
 */
export const LIEN_EDITEUR = 'https://pariso.tech/plateformes/omnicare';

/** Ce que l'on dit d'une page aux moteurs. */
export type PageReferencee =
  /** Une page de la liste : SEO.PAGES.<cle>. */
  | { type: 'liste'; cle: string; chemin: string }
  /** Une page dont le contenu donne le titre (une pharmacie). */
  | { type: 'contenu'; chemin: string; titre: (nom: string) => string; description: (nom: string) => string }
  /** Une page publique pas encore chargee : le nom seul, toujours indexable. */
  | { type: 'attente'; chemin: string }
  /** Une page a ne pas indexer. */
  | { type: 'privee' };

/** Le chemin d'une adresse, sans barre initiale, ni « ? », ni « # ». */
export function cheminDe(adresse: string): string {
  return adresse.split(/[?#]/)[0].replace(/^\/+/, '').replace(/\/+$/, '');
}

/** La page referencee d'une adresse, avant tout chargement. */
export function pageDeLAdresse(adresse: string): PageReferencee {
  const chemin = cheminDe(adresse);
  const page = PAGES_PUBLIQUES_REFERENCEES.find((p) => p.chemin === chemin);
  if (page) return { type: 'liste', cle: page.cle, chemin };
  if (/^pharmacie\/[^/]+$/.test(chemin)) return { type: 'attente', chemin };
  return { type: 'privee' };
}

@Injectable({ providedIn: 'root' })
export class ReferencementService {
  private readonly router = inject(Router);
  private readonly i18n = inject(I18nService);
  private readonly plateforme = inject(PlateformeService);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);
  private readonly espace = inject(ESPACE_APPLICATION);
  private readonly destroyRef = inject(DestroyRef);

  private readonly page = signal<PageReferencee | null>(null);
  private demarre = false;

  constructor() {
    // La langue, le nom de la plateforme ou la page changent : tout suit.
    effect(() => {
      const page = this.page();
      if (page) this.appliquer(page);
    });
  }

  demarrer(): void {
    if (this.demarre || this.espace === 'pro' || this.espace === 'admin') return;
    this.demarre = true;
    const abonnement = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => this.page.set(pageDeLAdresse(e.urlAfterRedirects)));
    this.destroyRef.onDestroy(() => abonnement.unsubscribe());
  }

  /** La page d'une pharmacie est chargee : son nom et son quartier font le titre. */
  definirPharmacie(pharmacie: string, lieu: string): void {
    const page = this.page();
    if (!this.demarre || page?.type !== 'attente') return;
    const cleTitre = lieu ? 'SEO.PHARMACIE.TITRE' : 'SEO.PHARMACIE.TITRE_SANS_LIEU';
    this.page.set({
      type: 'contenu',
      chemin: page.chemin,
      titre: (nom) => this.i18n.t(cleTitre, { nom, pharmacie, lieu }),
      description: (nom) => this.i18n.t('SEO.PHARMACIE.DESCRIPTION', { nom, pharmacie }),
    });
  }

  /** La page ne montre rien (pharmacie fermee ou inconnue) : hors de Google. */
  marquerIntrouvable(): void {
    if (this.demarre) this.page.set({ type: 'privee' });
  }

  private appliquer(page: PageReferencee): void {
    if (page.type === 'privee') {
      this.plateforme.definirTitrePage(null);
      this.meta.updateTag({ name: 'robots', content: 'noindex' });
      this.document.head.querySelector('link[rel="canonical"]')?.remove();
      return;
    }
    this.meta.removeTag('name="robots"');
    this.adresseDeReference(page.chemin);
    if (page.type === 'attente') {
      this.plateforme.definirTitrePage(null);
      return;
    }
    const titre = page.type === 'liste'
      ? (nom: string) => this.i18n.t(`SEO.PAGES.${page.cle}.TITRE`, { nom })
      : page.titre;
    const description = page.type === 'liste'
      ? (nom: string) => this.i18n.t(`SEO.PAGES.${page.cle}.DESCRIPTION`, { nom })
      : page.description;
    // Lu ici, dans l'effet : un changement de nom met tout a jour.
    const nom = this.plateforme.nom();
    this.plateforme.definirTitrePage(titre);
    const texte = description(nom);
    this.meta.updateTag({ name: 'description', content: texte });
    this.meta.updateTag({ property: 'og:title', content: titre(nom) });
    this.meta.updateTag({ property: 'og:description', content: texte });
    this.meta.updateTag({ property: 'og:site_name', content: nom });
  }

  /** L'adresse de reference de la page (et celle de l'aperçu des partages). */
  private adresseDeReference(chemin: string): void {
    const adresse = `${this.document.location.origin}/${chemin}`;
    let lien = this.document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!lien) {
      lien = this.document.createElement('link');
      lien.rel = 'canonical';
      this.document.head.appendChild(lien);
    }
    lien.href = adresse;
    this.meta.updateTag({ property: 'og:url', content: adresse });
  }
}
