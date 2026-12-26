// 2026-12-26 : la couverture produit par produit, dans l'espace assureur.
// La regle d'un produit precis passe avant celle de sa categorie : l'exclure
// parmi les medicaments, ou le prendre malgre une categorie exclue.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import type { ProduitCatalogueAssureurView, ProduitCouvertureView } from '@baobaoheath/shared-types';
import { AssureurService } from '../../../core/services/assureur.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { CategorieProduitPipe } from '../../../shared/pipes/categorie-produit.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

/** Un taux saisi : vide = celui de la categorie ou de la carte ; sinon 1 a 100. */
export function tauxSaisi(v: string | number | null | undefined): number | null | undefined {
  const t = String(v ?? '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : undefined;
}

@Component({
  selector: 'app-produits-couverts',
  standalone: true,
  imports: [DatePipe, FormsModule, TranslatePipe, CategorieProduitPipe],
  templateUrl: './produits-couverts.component.html',
  styleUrl: './produits-couverts.component.scss',
})
export class ProduitsCouvertsComponent implements OnInit {
  private readonly service = inject(AssureurService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly regles = signal<ProduitCouvertureView[]>([]);
  readonly recherche = signal('');
  readonly resultats = signal<ProduitCatalogueAssureurView[] | null>(null);
  readonly taux = signal<Record<string, string>>({});
  readonly motif = signal<Record<string, string>>({});
  readonly envoi = signal(false);

  ngOnInit(): void {
    this.service.mesProduitsCouverture().subscribe({ next: (r) => this.regles.set(r.data ?? []), error: (e) => this.erreur(e) });
  }

  chercher(): void {
    const q = this.recherche().trim();
    if (q.length < 2) { this.resultats.set(null); return; }
    this.service.rechercherProduits(q).subscribe({ next: (r) => this.resultats.set(r.data ?? []), error: (e) => this.erreur(e) });
  }

  saisirTaux(id: string, v: string): void { this.taux.set({ ...this.taux(), [id]: v }); }
  saisirMotif(id: string, v: string): void { this.motif.set({ ...this.motif(), [id]: v }); }

  fixer(idMedicament: string, exclu: boolean): void {
    const taux = exclu ? null : tauxSaisi(this.taux()[idMedicament]);
    if (taux === undefined) { this.toastr.error(this.i18n.t('ASSUREUR.PRODUITS_COUVERTS.TAUX_INVALIDE')); return; }
    if (this.envoi()) return;
    this.envoi.set(true);
    const motif = this.motif()[idMedicament]?.trim();
    this.service.fixerProduitCouverture(idMedicament, { exclu, tauxPourcent: taux, ...(motif ? { motif } : {}) }).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.regles.set(r.data ?? []);
        this.majResultat(idMedicament, { exclu, tauxPourcent: taux });
        this.toastr.success(this.i18n.t('ASSUREUR.PRODUITS_COUVERTS.ENREGISTRE'));
      },
      error: (e) => this.erreur(e),
    });
  }

  retirer(idMedicament: string): void {
    this.service.retirerProduitCouverture(idMedicament).subscribe({
      next: (r) => {
        this.regles.set(r.data ?? []);
        this.majResultat(idMedicament, null);
        this.toastr.success(this.i18n.t('ASSUREUR.PRODUITS_COUVERTS.RETIRE'));
      },
      error: (e) => this.erreur(e),
    });
  }

  private majResultat(id: string, regle: ProduitCatalogueAssureurView['regle']): void {
    const r = this.resultats();
    if (r) this.resultats.set(r.map((p) => (p.idMedicament === id ? { ...p, regle } : p)));
  }

  private erreur(e: { error?: { message?: string } }): void {
    this.envoi.set(false);
    this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR'));
  }
}
