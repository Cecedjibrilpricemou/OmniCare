// shared/components/export-structure — les donnees de la structure en CSV
// (lot C des parametres, 2026-12-15).
//
// Le responsable telecharge, rubrique par rubrique, ce que sa structure a
// saisi. Les rubriques datees (caisse, connexions) suivent la periode
// choisie, trente jours par defaut. Aucun contenu medical : la page le dit.
// Un export trop large est refuse par l'API, avec le nombre de lignes : la
// page affiche son message, pour que l'on resserre la periode.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { RubriqueExportStructure } from '@baobaoheath/shared-types';

import { ExportStructureService } from '../../services/export-structure.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

/** Libelle, aide, icone ; `datee` : la periode s'applique. */
export const RUBRIQUES: Record<RubriqueExportStructure, { label: string; aide: string; icon: string; datee: boolean }> = {
  personnel: { label: 'PARAMETRES.EXPORT.PERSONNEL', aide: 'PARAMETRES.EXPORT.PERSONNEL_AIDE', icon: 'pi-users', datee: false },
  tarifs: { label: 'PARAMETRES.EXPORT.TARIFS', aide: 'PARAMETRES.EXPORT.TARIFS_AIDE', icon: 'pi-wallet', datee: false },
  caisse: { label: 'PARAMETRES.EXPORT.CAISSE', aide: 'PARAMETRES.EXPORT.CAISSE_AIDE', icon: 'pi-money-bill', datee: true },
  connexions: { label: 'PARAMETRES.EXPORT.CONNEXIONS', aide: 'PARAMETRES.EXPORT.CONNEXIONS_AIDE', icon: 'pi-shield', datee: true },
  stock: { label: 'PARAMETRES.EXPORT.STOCK', aide: 'PARAMETRES.EXPORT.STOCK_AIDE', icon: 'pi-box', datee: false },
  lots: { label: 'PARAMETRES.EXPORT.LOTS', aide: 'PARAMETRES.EXPORT.LOTS_AIDE', icon: 'pi-calendar', datee: false },
};

/** Le texte d'un Blob ; `FileReader` la ou `Blob.text` manque (anciens navigateurs). */
function lireTexte(b: Blob): Promise<string> {
  if (typeof b.text === 'function') return b.text();
  return new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result ?? ''));
    r.onerror = () => ko(r.error);
    r.readAsText(b);
  });
}

const JOUR_MS = 24 * 60 * 60 * 1000;
const jour = (d: Date) => d.toISOString().slice(0, 10);

@Component({
  selector: 'app-export-structure',
  standalone: true,
  imports: [FormsModule, TranslatePipe],
  templateUrl: './export-structure.component.html',
  styleUrl: './export-structure.component.scss',
})
export class ExportStructureComponent implements OnInit {
  private readonly service = inject(ExportStructureService);
  private readonly i18n = inject(I18nService);

  readonly infos = RUBRIQUES;
  readonly rubriques = signal<RubriqueExportStructure[] | null>(null);
  readonly du = signal(jour(new Date(Date.now() - 29 * JOUR_MS)));
  readonly au = signal(jour(new Date()));
  /** La rubrique en cours de telechargement. */
  readonly enCours = signal<RubriqueExportStructure | null>(null);
  readonly erreur = signal('');
  readonly chargementEchoue = signal(false);

  readonly aDesDatees = computed(() => (this.rubriques() ?? []).some((r) => RUBRIQUES[r].datee));
  readonly periodeValide = computed(() => !!this.du() && !!this.au() && this.du() <= this.au());

  ngOnInit(): void {
    this.service.rubriques().subscribe({
      next: (r) => this.rubriques.set(r.data?.rubriques ?? []),
      error: () => this.chargementEchoue.set(true),
    });
  }

  telecharger(r: RubriqueExportStructure): void {
    if (this.enCours()) return;
    const datee = RUBRIQUES[r].datee;
    if (datee && !this.periodeValide()) return;
    this.enCours.set(r);
    this.erreur.set('');
    this.service.telecharger(r, datee ? { du: this.du(), au: this.au() } : undefined).subscribe({
      next: (reponse) => {
        this.enCours.set(null);
        const corps = reponse.body;
        if (!corps) return;
        const trouve = /filename="([^"]+)"/.exec(reponse.headers.get('Content-Disposition') ?? '');
        const url = URL.createObjectURL(corps);
        const a = document.createElement('a');
        a.href = url;
        a.download = trouve?.[1] ?? `${r}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: async (err) => {
        this.enCours.set(null);
        this.erreur.set(await this.messageDe(err));
      },
    });
  }

  /** La reponse d'erreur arrive en Blob : on lit le message du serveur. */
  private async messageDe(err: unknown): Promise<string> {
    const e = err as { error?: unknown };
    if (e?.error instanceof Blob) {
      try {
        const corps = JSON.parse(await lireTexte(e.error)) as { error?: string; message?: string };
        return corps.error ?? corps.message ?? this.i18n.t('COMMON.ERROR_GENERIC');
      } catch {
        return this.i18n.t('COMMON.ERROR_GENERIC');
      }
    }
    return this.i18n.t('COMMON.ERROR_GENERIC');
  }
}
