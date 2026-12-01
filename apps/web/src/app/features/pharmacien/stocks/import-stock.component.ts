// La fenetre d'import du stock par Excel (2026-12-01). Reservee au titulaire.
//
// 1. Le fichier est lu dans le navigateur ; 2. chaque produit est retrouve
// dans le catalogue national ; 3. le titulaire relit, ligne par ligne ;
// 4. seules les lignes reconnues entrent en stock, par l'approvisionnement
// existant (lots, peremption, prix d'achat, trace dans les mouvements).
import { Component, EventEmitter, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { lireTableur } from '../../../shared/utils/tableur';
import { analyserTableur, LigneImport } from './import-stock';

type LigneVue = LigneImport & { idMedicament: string | null; produitTrouve: string | null };

const PAR_ENVOI = 200;
const LIGNES_MAX = 1000;

@Component({
  selector: 'app-import-stock',
  standalone: true,
  imports: [FormsModule, TranslatePipe],
  template: `
    <div class="bb-imp__voile" role="dialog" aria-modal="true" aria-labelledby="imp-titre">
      <section class="bb-imp">
        <h2 id="imp-titre" class="bb-imp__titre">{{ 'PHARMACIEN.IMPORT_STOCK.TITRE' | translate }}</h2>
        <p class="bb-imp__aide">{{ 'PHARMACIEN.IMPORT_STOCK.AIDE' | translate }}</p>

        <input class="bb-imp__fichier" type="file" accept=".xlsx,.csv" (change)="choisir($event)" [disabled]="enCours()" />

        @if (erreur()) { <p class="bb-imp__erreur" role="alert">{{ erreur() }}</p> }

        @if (lignes().length) {
          <p class="bb-imp__bilan" role="status">
            {{ 'PHARMACIEN.IMPORT_STOCK.BILAN' | translate: { ok: aImporter().length, total: lignes().length } }}
          </p>
          <div class="bb-imp__table-wrap">
            <table class="bb-imp__table">
              <thead><tr>
                <th>{{ 'PHARMACIEN.IMPORT_STOCK.COL_LIGNE' | translate }}</th>
                <th>{{ 'PHARMACIEN.IMPORT_STOCK.COL_PRODUIT' | translate }}</th>
                <th>{{ 'PHARMACIEN.IMPORT_STOCK.COL_QTE' | translate }}</th>
                <th>{{ 'PHARMACIEN.IMPORT_STOCK.COL_ETAT' | translate }}</th>
              </tr></thead>
              <tbody>
                @for (l of lignes(); track l.numero) {
                  <tr [class.bb-imp__ko]="!l.idMedicament || l.erreur">
                    <td>{{ l.numero }}</td>
                    <td>{{ l.produitTrouve ?? (l.libelle || l.codeBarres || l.amm) }}</td>
                    <td>{{ l.quantite ?? '—' }}</td>
                    <td>{{ etat(l) | translate }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <label class="bb-imp__label" for="imp-fournisseur">{{ 'PHARMACIEN.IMPORT_STOCK.FOURNISSEUR' | translate }}</label>
          <input id="imp-fournisseur" class="bb-imp__champ" maxlength="200" [ngModel]="fournisseur()" (ngModelChange)="fournisseur.set($event)" />
        }

        <div class="bb-imp__actions">
          <button class="bb-imp__btn bb-imp__btn--plat" type="button" (click)="ferme.emit()" [disabled]="enCours()">{{ 'COMMON.CANCEL' | translate }}</button>
          <button class="bb-imp__btn" type="button" data-action="importer" (click)="importer()"
                  [disabled]="enCours() || !aImporter().length || fournisseur().trim().length < 2">
            {{ 'PHARMACIEN.IMPORT_STOCK.IMPORTER' | translate: { n: aImporter().length } }}
          </button>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .bb-imp__voile { position: fixed; inset: 0; z-index: 1300; display: grid; place-items: center; padding: 16px; background: rgb(0 0 0 / 50%); }
    .bb-imp { width: min(100%, 760px); max-height: calc(100vh - 32px); overflow: auto; display: grid; gap: 10px; padding: 20px;
      background: var(--bb-surface-card); color: var(--bb-text-primary); border: 1px solid var(--bb-border-light); border-radius: var(--bb-radius-lg); }
    .bb-imp__titre { margin: 0; font-size: 18px; font-weight: 800; }
    .bb-imp__aide, .bb-imp__bilan { margin: 0; font-size: 13.5px; color: var(--bb-text-secondary); }
    .bb-imp__erreur { margin: 0; color: var(--bb-danger); }
    .bb-imp__table-wrap { max-height: 320px; overflow: auto; border: 1px solid var(--bb-border-light); border-radius: var(--bb-radius); }
    .bb-imp__table { width: 100%; border-collapse: collapse; font-size: 13px;
      th, td { padding: 6px 8px; text-align: left; border-bottom: 1px solid var(--bb-border-light); }
      th { position: sticky; top: 0; background: var(--bb-surface-1); } }
    .bb-imp__ko td { color: var(--bb-danger); }
    .bb-imp__label { font-size: 13px; font-weight: 700; color: var(--bb-text-secondary); }
    .bb-imp__champ { padding: 8px 10px; font: inherit; color: var(--bb-text-primary); background: var(--bb-surface-0); border: 1px solid var(--bb-border); border-radius: var(--bb-radius); }
    .bb-imp__actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
    .bb-imp__btn { min-height: 40px; padding: 0 16px; border: none; border-radius: var(--bb-radius-pill); font-weight: 700; color: #fff; background: var(--bb-primary); cursor: pointer; }
    .bb-imp__btn--plat { color: var(--bb-text-primary); background: var(--bb-surface-1); border: 1px solid var(--bb-border); }
    .bb-imp__btn:disabled { opacity: .55; cursor: not-allowed; }
  `],
})
export class ImportStockComponent {
  private pharma = inject(PharmacienService);
  private i18n = inject(I18nService);

  @Output() ferme = new EventEmitter<void>();
  /** Le nombre de lignes entrees en stock. */
  @Output() importe = new EventEmitter<number>();

  readonly lignes = signal<LigneVue[]>([]);
  readonly erreur = signal('');
  readonly enCours = signal(false);
  readonly fournisseur = signal(this.i18n.t('PHARMACIEN.IMPORT_STOCK.FOURNISSEUR_DEFAUT'));
  readonly aImporter = computed(() => this.lignes().filter((l) => l.idMedicament && !l.erreur));

  etat(l: LigneVue): string {
    if (l.erreur) return `PHARMACIEN.IMPORT_STOCK.ERR_${l.erreur}`;
    return l.idMedicament ? 'PHARMACIEN.IMPORT_STOCK.OK' : 'PHARMACIEN.IMPORT_STOCK.INTROUVABLE';
  }

  async choisir(event: Event): Promise<void> {
    const fichier = (event.target as HTMLInputElement).files?.[0];
    if (!fichier) return;
    this.erreur.set('');
    this.lignes.set([]);
    this.enCours.set(true);
    try {
      const analyse = analyserTableur(await lireTableur(fichier));
      if (analyse.erreur) throw new Error(this.i18n.t(`PHARMACIEN.IMPORT_STOCK.ERR_${analyse.erreur}`));
      if (analyse.lignes.length > LIGNES_MAX) throw new Error(this.i18n.t('PHARMACIEN.IMPORT_STOCK.ERR_TROP', { max: LIGNES_MAX }));
      await this.rapprocher(analyse.lignes);
    } catch (e) {
      this.erreur.set((e as Error).message || this.i18n.t('COMMON.ERROR_GENERIC'));
    } finally {
      this.enCours.set(false);
    }
  }

  /** Retrouver chaque produit dans le catalogue national. */
  async rapprocher(lignes: LigneImport[]): Promise<void> {
    if (!lignes.length) { this.lignes.set([]); return; }
    const r = await firstValueFrom(this.pharma.rapprocherProduitsImport(
      lignes.map((l) => ({
        ...(l.codeBarres ? { codeBarres: l.codeBarres } : {}),
        ...(l.amm ? { amm: l.amm } : {}),
        ...(l.libelle ? { libelle: l.libelle } : {}),
      })),
    ));
    const trouves = r.data ?? [];
    this.lignes.set(lignes.map((l, i) => ({ ...l, idMedicament: trouves[i]?.idMedicament ?? null, produitTrouve: trouves[i]?.libelle ?? null })));
  }

  /** Seules les lignes reconnues entrent en stock, par paquets de 200. */
  async importer(): Promise<void> {
    const lignes = this.aImporter();
    if (!lignes.length || this.enCours()) return;
    this.enCours.set(true);
    this.erreur.set('');
    const aujourdhui = new Date().toISOString().slice(0, 10);
    try {
      for (let i = 0; i < lignes.length; i += PAR_ENVOI) {
        await firstValueFrom(this.pharma.enregistrerApprovisionnement({
          fournisseur: this.fournisseur().trim(),
          dateFacture: aujourdhui,
          lignes: lignes.slice(i, i + PAR_ENVOI).map((l) => ({
            idMedicament: l.idMedicament!,
            quantite: l.quantite!,
            ...(l.numeroLot ? { numeroLot: l.numeroLot } : {}),
            ...(l.datePeremption ? { datePeremption: l.datePeremption } : {}),
            ...(l.prixAchatGnf !== null ? { prixAchatGnf: l.prixAchatGnf } : {}),
          })),
        }));
      }
      this.importe.emit(lignes.length);
    } catch (e) {
      const err = e as { error?: { error?: string; message?: string } };
      this.erreur.set(err?.error?.error ?? err?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'));
    } finally {
      this.enCours.set(false);
    }
  }
}
