// shared/services/i18n.service.ts
import { Injectable, signal, effect } from '@angular/core';
import type { TextesSiteView } from '@baobaoheath/shared-types';

import FR from '../i18n/fr.json';
import EN from '../i18n/en.json';

export type Lang = 'fr' | 'en';

type NestedRecord = { [key: string]: string | NestedRecord };

@Injectable({ providedIn: 'root' }) // ← CORRECTION
export class I18nService {
  readonly lang = signal<Lang>(
    (localStorage.getItem('bb-lang') as Lang) ?? 'fr'
  );

  private readonly translations: Record<Lang, NestedRecord> = {
    fr: FR as NestedRecord,
    en: EN as NestedRecord
  };

  /**
   * Les textes changes par le super-admin (2026-12-12), lus au demarrage avec
   * les parametres publics. Ils passent avant ceux du code ; un signal, pour
   * que les ecrans suivent une publication sans rechargement.
   */
  private readonly surcharges = signal<TextesSiteView>({ fr: {}, en: {} });

  /** Tous les noms de textes du code, une fois pour toutes (ecran du super-admin). */
  private clesCache: string[] | null = null;

  constructor() {
    effect(() => {
      localStorage.setItem('bb-lang', this.lang());
      document.documentElement.setAttribute('lang', this.lang());
    });
  }

  t(key: string, params?: Record<string, string | number>): string {
    const lang = this.lang();
    const change = this.surcharges()[lang][key];
    const val = typeof change === 'string' ? change : this.origine(key, lang);
    if (val === null) return key;

    if (params) {
      return val.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, p) =>
        String(params[p] ?? `{{${p}}}`)
      );
    }

    return val;
  }

  /** Le texte du code, sans le changement du super-admin ; `null` s'il n'existe pas. */
  origine(key: string, lang: Lang): string | null {
    const keys = key.split('.');
    let val: NestedRecord | string = this.translations[lang];

    for (const k of keys) {
      if (typeof val === 'object' && val !== null) {
        val = val[k];
      } else {
        break;
      }
    }

    return typeof val === 'string' ? val : null;
  }

  /** Le texte change par le super-admin, ou `null`. */
  change(key: string, lang: Lang): string | null {
    const textes = this.surcharges()[lang];
    return Object.hasOwn(textes, key) ? textes[key]! : null;
  }

  /** Au demarrage : les textes en service. */
  appliquerTextes(textes: TextesSiteView): void {
    this.surcharges.set({ fr: { ...textes.fr }, en: { ...textes.en } });
  }

  /** Apres une publication : l'ecran suit tout de suite ; `null` remet le texte du code. */
  remplacerTexte(key: string, lang: Lang, valeur: string | null): void {
    this.surcharges.update((s) => {
      const langue = { ...s[lang] };
      if (valeur === null) delete langue[key];
      else langue[key] = valeur;
      return { ...s, [lang]: langue };
    });
  }

  /** Les noms de tous les textes du code, en francais (la langue de reference). */
  toutesLesCles(): string[] {
    if (!this.clesCache) {
      const cles: string[] = [];
      const parcourir = (o: NestedRecord, prefixe: string): void => {
        for (const [k, v] of Object.entries(o)) {
          const cle = prefixe ? `${prefixe}.${k}` : k;
          if (typeof v === 'string') cles.push(cle);
          else parcourir(v, cle);
        }
      };
      parcourir(this.translations.fr, '');
      this.clesCache = cles;
    }
    return this.clesCache;
  }

  toggle(): void { this.lang.update(l => (l === 'fr' ? 'en' : 'fr')); }
  setLang(lang: Lang): void { this.lang.set(lang); }
}