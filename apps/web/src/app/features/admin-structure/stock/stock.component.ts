// features/admin-structure/stock — le stock de la clinique (lot 9a,
// 2026-12-04).
//
// Les receptions (medicament du catalogue, quantite, lot, peremption, prix
// d'achat), le seuil d'alerte et le prix de vente de chaque fiche. Les
// alertes passent en tete : rupture, sous le seuil, perime ou bientot.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { Subject, catchError, debounceTime, distinctUntilChanged, switchMap, of } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ToastrService } from 'ngx-toastr';
import type { ARegulariserView, ApiResponse, ProduitCatalogueView, ReceptionStockDto, StockCliniqueView } from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-stock-clinique',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './stock.component.html',
  styleUrl: './stock.component.scss',
})
export class StockCliniqueComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly fiches = signal<StockCliniqueView[]>([]);
  /** Lot 9b : les prises donnees sans stock, a sortir au retour du stock. */
  readonly aRegulariser = signal<ARegulariserView[]>([]);
  readonly chargement = signal(true);
  readonly enCours = signal(false);

  // ── La reception ────────────────────────────────────────────────────
  readonly recherche = signal('');
  readonly resultats = signal<ProduitCatalogueView[]>([]);
  readonly produit = signal<ProduitCatalogueView | null>(null);
  readonly quantite = signal<number | null>(null);
  readonly unite = signal('');
  readonly numeroLot = signal('');
  readonly peremption = signal('');
  readonly prixAchat = signal<number | null>(null);
  private readonly termes = new Subject<string>();

  // ── Le reglage d'une fiche ──────────────────────────────────────────
  readonly enReglage = signal<string | null>(null);
  readonly seuil = signal<number | null>(null);
  readonly prixVente = signal<number | null>(null);

  constructor() {
    this.termes.pipe(
      debounceTime(250),
      distinctUntilChanged(),
      // L'erreur est rattrapee dans switchMap : rattrapee apres, elle fermait le flux
      // et plus aucune recherche ne partait jusqu'au rechargement de la page.
      switchMap((q) => (q.trim().length < 2
        ? of({ success: true, data: [] } as ApiResponse<ProduitCatalogueView[]>)
        : this.api.get<ApiResponse<ProduitCatalogueView[]>>('/stock-clinique/catalogue', { q }).pipe(
          catchError(() => of({ success: false, data: [] } as ApiResponse<ProduitCatalogueView[]>)),
        ))),
      takeUntilDestroyed(),
    ).subscribe((r) => this.resultats.set(r.data ?? []));
  }

  ngOnInit(): void {
    this.charger();
    this.chargerARegulariser();
  }

  chargerARegulariser(): void {
    this.api.get<ApiResponse<ARegulariserView[]>>('/stock-clinique/a-regulariser').subscribe({
      next: (r) => this.aRegulariser.set(r.data ?? []),
      error: () => this.aRegulariser.set([]),
    });
  }

  regulariser(a: ARegulariserView): void {
    if (this.enCours() || a.enStock < a.quantite) return;
    this.enCours.set(true);
    this.api.post<ApiResponse<ARegulariserView[]>>(`/stock-clinique/a-regulariser/${a.id}`, {}).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.aRegulariser.set(r.data ?? []);
        this.charger();
        this.toastr.success(this.i18n.t('STOCK_CLINIQUE.REGULARISE'));
      },
      error: (e) => { this.enCours.set(false); this.erreur(e); },
    });
  }

  charger(): void {
    this.api.get<ApiResponse<StockCliniqueView[]>>('/stock-clinique').subscribe({
      next: (r) => { this.fiches.set(r.data ?? []); this.chargement.set(false); },
      error: (e) => { this.chargement.set(false); this.erreur(e); },
    });
  }

  chercher(q: string): void {
    this.recherche.set(q);
    this.termes.next(q);
  }

  choisir(p: ProduitCatalogueView): void {
    this.produit.set(p);
    this.resultats.set([]);
    this.recherche.set('');
  }

  peutRecevoir(): boolean {
    const q = this.quantite();
    return !!this.produit() && q !== null && Number.isInteger(q) && q > 0 && !this.enCours();
  }

  recevoir(): void {
    if (!this.peutRecevoir()) return;
    const dto: ReceptionStockDto = { idMedicament: this.produit()!.id, quantite: this.quantite()! };
    if (this.unite().trim()) dto.unite = this.unite().trim();
    if (this.numeroLot().trim()) dto.numeroLot = this.numeroLot().trim();
    if (this.peremption()) dto.datePeremption = new Date(`${this.peremption()}T00:00:00.000Z`).toISOString();
    const p = this.prixAchat();
    if (p !== null && Number.isInteger(p) && p >= 0) dto.prixAchatGnf = p;
    this.enCours.set(true);
    this.api.post<ApiResponse<StockCliniqueView>>('/stock-clinique/receptions', dto).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.remplacer(r.data);
        this.chargerARegulariser();
        this.produit.set(null);
        this.quantite.set(null);
        this.unite.set('');
        this.numeroLot.set('');
        this.peremption.set('');
        this.prixAchat.set(null);
        this.toastr.success(this.i18n.t('STOCK_CLINIQUE.RECU'));
      },
      error: (e) => { this.enCours.set(false); this.erreur(e); },
    });
  }

  ouvrirReglage(f: StockCliniqueView): void {
    this.enReglage.set(f.id);
    this.seuil.set(f.seuilAlerte);
    this.prixVente.set(f.prixVenteGnf);
  }

  enregistrerReglage(f: StockCliniqueView): void {
    const s = this.seuil();
    const p = this.prixVente();
    if (s === null || !Number.isInteger(s) || s < 0 || this.enCours()) return;
    const prix = p === null || (p as unknown) === '' ? null : Number(p);
    if (prix !== null && (!Number.isInteger(prix) || prix < 0)) return;
    this.enCours.set(true);
    this.api.patch<ApiResponse<StockCliniqueView>>(`/stock-clinique/${f.id}`, { seuilAlerte: s, prixVenteGnf: prix }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.remplacer(r.data);
        this.enReglage.set(null);
        this.toastr.success(this.i18n.t('STOCK_CLINIQUE.REGLE'));
      },
      error: (e) => { this.enCours.set(false); this.erreur(e); },
    });
  }

  private remplacer(f: StockCliniqueView): void {
    this.fiches.update((l) => (l.some((x) => x.id === f.id) ? l.map((x) => (x.id === f.id ? f : x)) : [f, ...l]));
  }

  private erreur(e: unknown): void {
    const r = e as { error?: { error?: string } };
    this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
