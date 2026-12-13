// features/admin/textes-site — les textes des ecrans (2026-12-12).
//
// Le super-admin change n'importe quel texte de n'importe quel ecran :
//   - il le trouve par les mots qu'il voit a l'ecran, ou par espace ;
//   - il ecrit sa version, en francais et en anglais, et voit l'apercu ;
//   - il publie : l'ecran suit tout de suite, les autres visiteurs au
//     chargement suivant ;
//   - il peut remettre le texte d'origine, et relire l'historique.
//
// Les regles (vide, balise, longueur, valeurs `{{numero}}`) sont celles de
// l'API, partagees : l'ecran explique avant meme d'envoyer. Chaque
// publication va au journal d'audit.
//
// Lot B (2026-12-13) : les textes longs des pages publiques se mettent en
// forme « comme WhatsApp » (*gras*, _italique_, titres, listes, liens), par
// une barre de boutons ; l'apercu montre le resultat tel que le site l'affiche.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import { erreurTexteSite, estTexteRiche, lienAutorise, longueurMaxTexteSite, valeursDuTexte } from '@baobaoheath/shared-types';
import type { ErreurTexteSite, TexteSiteVersionView } from '@baobaoheath/shared-types';

import { AdminService } from '../../../core/services/admin.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService, Lang } from '../../../shared/services/i18n.service';
import { TexteRicheComponent } from '../../../shared/components/texte-riche/texte-riche.component';
import { Edition, Format, ajouterLien, completerAdresse, mettreEnForme } from './mise-en-forme';

/** Les boutons de mise en forme, dans l'ordre de la barre ; chacun dit son nom en clair. */
export const FORMATS: readonly Format[] = ['gras', 'italique', 'titre', 'soustitre', 'puces', 'numeros'];

/** Au-dela, on demande d'affiner : une liste de 6 000 textes ne se lit pas. */
export const RESULTATS_MAX = 50;
export const LANGUES: readonly Lang[] = ['fr', 'en'];

/**
 * Les espaces, pour trier : chaque section des textes va dans l'un d'eux.
 * Une section absente d'ici est « Commun ».
 */
export const ESPACES: Readonly<Record<string, readonly string[]>> = {
  ACCUEIL: ['LANDING', 'PUBLIC', 'AUTH', 'VERIF_QR', 'AGREMENT', 'ECRIRE_STRUCTURE'],
  PATIENT: ['PATIENT', 'TEST_APPAREIL'],
  SOIGNANTS: ['MEDECIN', 'INFIRMIER', 'ASC', 'HOSPI', 'PLAN_SOINS', 'PLAN_LITS', 'TELE_SEANCE', 'TELE_APPEL', 'LABO', 'BRIS_DE_GLACE'],
  CLINIQUE: ['HOPITAL', 'ADMIN_STRUCTURE', 'PROFIL_STRUCTURE', 'APPARENCE', 'STOCK_CLINIQUE', 'BOITE_STRUCTURE', 'METIERS', 'SPECIALITE', 'RELEVE'],
  PHARMACIE: ['PHARMACIEN', 'ACTIVITE_PHARMACIE', 'EQUIPES_OFFICINE', 'CATALOGUE', 'LIVREUR'],
  ASSURANCE: ['ASSUREUR'],
  ADMIN: ['ADMIN', 'EXPORT'],
};
export const NOMS_ESPACES = [...Object.keys(ESPACES), 'COMMUN'] as const;

export function espaceDe(cle: string): string {
  const section = cle.split('.')[0]!;
  return Object.entries(ESPACES).find(([, sections]) => sections.includes(section))?.[0] ?? 'COMMUN';
}

/** Pour chercher sans se soucier des accents ni des majuscules. */
export function normaliser(texte: string): string {
  return texte.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Une ligne de la liste : un texte, ses deux langues. */
export interface LigneTexte {
  cle: string;
  origine: Record<Lang, string>;
  change: Record<Lang, string | null>;
}

@Component({
  selector: 'app-textes-site',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, TranslatePipe, TexteRicheComponent],
  templateUrl: './textes-site.component.html',
  styleUrl: './textes-site.component.scss',
})
export class TextesSiteComponent implements OnInit {
  private admin = inject(AdminService);
  private toastr = inject(ToastrService);
  readonly i18n = inject(I18nService);

  readonly langues = LANGUES;
  readonly formats = FORMATS;
  readonly espaceDe = espaceDe;
  readonly espaces = NOMS_ESPACES;

  /** La version en service de chaque texte deja change, par `cle|langue`. */
  readonly versions = signal<Record<string, TexteSiteVersionView>>({});
  readonly chargement = signal(true);

  readonly recherche = signal('');
  readonly espace = signal('');
  readonly seulementChanges = signal(false);

  /** Le texte ouvert, ses brouillons par langue, son historique. */
  readonly ouvert = signal<string | null>(null);
  readonly brouillons = signal<Record<Lang, string>>({ fr: '', en: '' });
  readonly historique = signal<Record<Lang, TexteSiteVersionView[] | null>>({ fr: null, en: null });
  readonly enCours = signal<Lang | null>(null);
  /** Le lien en preparation : la langue et la selection qu'il remplacera. */
  readonly lien = signal<{ lang: Lang; debut: number; fin: number } | null>(null);
  readonly adresseLien = signal('');
  readonly lienRefuse = signal(false);

  ngOnInit(): void {
    this.admin.textesSite().subscribe({
      next: (r) => {
        const parCle: Record<string, TexteSiteVersionView> = {};
        for (const v of r.data ?? []) parCle[`${v.cle}|${v.langue}`] = v;
        this.versions.set(parCle);
        this.chargement.set(false);
      },
      error: (err) => { this.chargement.set(false); this.erreur(err, 'ADMIN.TEXTES.ERR_CHARGER'); },
    });
  }

  private ligne(cle: string): LigneTexte {
    return {
      cle,
      origine: { fr: this.i18n.origine(cle, 'fr') ?? '', en: this.i18n.origine(cle, 'en') ?? '' },
      change: { fr: this.i18n.change(cle, 'fr'), en: this.i18n.change(cle, 'en') },
    };
  }

  /** Il faut un mot, un espace ou « changes seulement » : sinon rien n'est liste. */
  readonly filtreActif = computed(() =>
    this.recherche().trim().length >= 2 || !!this.espace() || this.seulementChanges());

  /** Les textes qui repondent aux filtres, tous ; l'ecran n'en montre que les premiers. */
  readonly trouves = computed<LigneTexte[]>(() => {
    if (!this.filtreActif()) return [];
    const mots = normaliser(this.recherche().trim()).split(/\s+/).filter(Boolean);
    const espace = this.espace();
    const seulementChanges = this.seulementChanges();
    const resultat: LigneTexte[] = [];
    for (const cle of this.i18n.toutesLesCles()) {
      if (espace && espaceDe(cle) !== espace) continue;
      const l = this.ligne(cle);
      if (seulementChanges && l.change.fr === null && l.change.en === null) continue;
      if (mots.length) {
        const botte = normaliser([cle, l.origine.fr, l.origine.en, l.change.fr ?? '', l.change.en ?? ''].join(' '));
        if (!mots.every((m) => botte.includes(m))) continue;
      }
      resultat.push(l);
    }
    return resultat;
  });

  readonly affiches = computed(() => this.trouves().slice(0, RESULTATS_MAX));

  /** Le texte ouvert, a jour apres une publication. */
  readonly ligneOuverte = computed(() => {
    const cle = this.ouvert();
    this.versions();
    return cle ? this.ligne(cle) : null;
  });

  /** Lot B : le texte ouvert accepte la mise en forme. */
  readonly estRiche = computed(() => {
    const cle = this.ouvert();
    return !!cle && estTexteRiche(cle);
  });

  ouvrir(cle: string): void {
    this.lien.set(null);
    if (this.ouvert() === cle) { this.ouvert.set(null); return; }
    const l = this.ligne(cle);
    this.ouvert.set(cle);
    this.brouillons.set({ fr: l.change.fr ?? l.origine.fr, en: l.change.en ?? l.origine.en });
    this.historique.set({ fr: null, en: null });
  }

  ecrire(lang: Lang, texte: string): void {
    this.brouillons.update((b) => ({ ...b, [lang]: texte }));
  }

  /** Ce qui empeche de publier ce brouillon, ou `null`. */
  erreurDe(lang: Lang): ErreurTexteSite | null {
    const l = this.ligneOuverte();
    return l ? erreurTexteSite(l.origine[lang], this.brouillons()[lang], this.estRiche()) : null;
  }

  messageErreur(e: ErreurTexteSite): string {
    switch (e.code) {
      case 'TROP_LONG': return this.i18n.t('ADMIN.TEXTES.ERR_TROP_LONG', { max: e.max });
      case 'VALEUR_MANQUANTE':
      case 'VALEUR_INCONNUE':
        return this.i18n.t('ADMIN.TEXTES.ERR_' + e.code, { valeurs: e.valeurs.map((v) => `{{${v}}}`).join(', ') });
      case 'LIEN_INTERDIT': return this.i18n.t('ADMIN.TEXTES.ERR_LIEN_INTERDIT', { liens: e.liens.join(', ') });
      default: return this.i18n.t('ADMIN.TEXTES.ERR_' + e.code);
    }
  }

  longueurMax(lang: Lang): number {
    const l = this.ligneOuverte();
    return l ? longueurMaxTexteSite(l.origine[lang], this.estRiche()) : 0;
  }

  /** Les valeurs que l'ecran remplit, a garder : `{{numero}}`. */
  valeurs(lang: Lang): string[] {
    const l = this.ligneOuverte();
    return l ? valeursDuTexte(l.origine[lang]).map((v) => `{{${v}}}`) : [];
  }

  /** Le texte en service : celui de l'admin, sinon celui d'origine. */
  enService(lang: Lang): string {
    const l = this.ligneOuverte();
    return l ? l.change[lang] ?? l.origine[lang] : '';
  }

  peutPublier(lang: Lang): boolean {
    return this.enCours() === null && !this.erreurDe(lang) && this.brouillons()[lang].trim() !== this.enService(lang);
  }

  /** La version publiee quand le code avait un autre texte d'origine. */
  origineChangee(cle: string, lang: Lang): boolean {
    const v = this.versions()[`${cle}|${lang}`];
    return !!v && v.valeur !== null && v.origine !== (this.i18n.origine(cle, lang) ?? '');
  }

  publier(lang: Lang): void {
    if (!this.peutPublier(lang)) return;
    this.envoyer(lang, this.brouillons()[lang].trim());
  }

  remettreOrigine(lang: Lang): void {
    const l = this.ligneOuverte();
    if (!l || l.change[lang] === null || this.enCours() !== null) return;
    this.envoyer(lang, null);
  }

  private envoyer(lang: Lang, valeur: string | null): void {
    const l = this.ligneOuverte();
    if (!l) return;
    this.enCours.set(lang);
    this.admin.publierTexteSite({ cle: l.cle, langue: lang, valeur, origine: l.origine[lang] }).subscribe({
      next: (r) => {
        this.enCours.set(null);
        const v = r.data;
        if (v) this.versions.update((s) => ({ ...s, [`${v.cle}|${v.langue}`]: v }));
        this.i18n.remplacerTexte(l.cle, lang, valeur);
        this.brouillons.update((b) => ({ ...b, [lang]: valeur ?? l.origine[lang] }));
        if (this.historique()[lang]) this.chargerHistorique(lang);
        this.toastr.success(
          this.i18n.t(valeur === null ? 'ADMIN.TEXTES.OK_ORIGINE' : 'ADMIN.TEXTES.OK_PUBLIE'),
          this.i18n.t('COMMON.SUCCESS'),
        );
      },
      error: (err) => { this.enCours.set(null); this.erreur(err, 'ADMIN.TEXTES.ERR_PUBLIER'); },
    });
  }

  basculerHistorique(lang: Lang): void {
    if (this.historique()[lang]) { this.historique.update((h) => ({ ...h, [lang]: null })); return; }
    this.chargerHistorique(lang);
  }

  private chargerHistorique(lang: Lang): void {
    const cle = this.ouvert();
    if (!cle) return;
    this.admin.historiqueTexteSite(cle, lang).subscribe({
      next: (r) => { if (this.ouvert() === cle) this.historique.update((h) => ({ ...h, [lang]: r.data ?? [] })); },
      error: (err) => this.erreur(err, 'ADMIN.TEXTES.ERR_HISTORIQUE'),
    });
  }

  // ── Lot B : la barre de mise en forme ──────────────────────────────

  /** Le geste d'un bouton : le brouillon change, la selection suit. */
  private appliquer(zone: HTMLTextAreaElement, lang: Lang, edition: Edition): void {
    this.ecrire(lang, edition.texte);
    zone.value = edition.texte;
    zone.focus();
    zone.setSelectionRange(edition.debut, edition.fin);
  }

  formater(zone: HTMLTextAreaElement, lang: Lang, format: Format): void {
    const exemple = this.i18n.t('ADMIN.TEXTES.EXEMPLE');
    this.appliquer(zone, lang, mettreEnForme(zone.value, zone.selectionStart, zone.selectionEnd, format, exemple));
  }

  /** « Lien » : on garde la selection, puis on demande l'adresse, sans fenetre surgissante. */
  ouvrirLien(zone: HTMLTextAreaElement, lang: Lang): void {
    const courant = this.lien();
    if (courant?.lang === lang) { this.lien.set(null); return; }
    this.lien.set({ lang, debut: zone.selectionStart, fin: zone.selectionEnd });
    this.adresseLien.set('');
    this.lienRefuse.set(false);
  }

  ajouterLien(zone: HTMLTextAreaElement, lang: Lang): void {
    const l = this.lien();
    if (!l || l.lang !== lang) return;
    const adresse = completerAdresse(this.adresseLien());
    if (!lienAutorise(adresse)) { this.lienRefuse.set(true); return; }
    this.lien.set(null);
    this.appliquer(zone, lang, ajouterLien(zone.value, l.debut, l.fin, adresse));
  }

  /** Reprendre une ancienne version dans le brouillon ; publier reste un geste a part. */
  reprendre(lang: Lang, v: TexteSiteVersionView): void {
    this.ecrire(lang, v.valeur ?? this.ligneOuverte()?.origine[lang] ?? '');
  }

  private erreur(err: unknown, cle: string): void {
    const e = err as { status?: number; error?: { error?: string } } | null;
    this.toastr.error(
      e?.status === 0 ? this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE') : e?.error?.error ?? this.i18n.t(cle),
      this.i18n.t('COMMON.ERROR_TITLE'),
    );
  }
}
