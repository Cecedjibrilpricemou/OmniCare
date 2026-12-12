// features/admin/prescription-distance — lot T5 (2026-12-12).
//
// Ce qui se prescrit, ou non, en consultation en ligne :
//   - les produits reglementes (stupefiants, psychotropes) sont refuses a
//     distance d'office ;
//   - la liste nationale des medicaments interdits a distance, vide au
//     depart, tenue ici par l'administration nationale.
//
// La case « reglemente » : l'import du catalogue et l'acceptation d'une
// demande de produit peuvent la cocher ; la decocher ne se fait qu'ici.
// Chaque geste demande un motif et va au journal d'audit. Ajouter un produit
// a la liste ne touche pas aux ordonnances deja signees.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { ProduitPrescriptionDistanceView } from '@baobaoheath/shared-types';

import { AdminService } from '../../../core/services/admin.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

/** Le motif le plus court accepte par l'API. */
export const MOTIF_MIN = 5;

/** Le geste en cours de confirmation, sur un produit. */
export type Geste = 'INTERDIRE' | 'RETIRER' | 'COCHER' | 'DECOCHER';

@Component({
  selector: 'app-prescription-distance',
  standalone: true,
  imports: [DatePipe, NgTemplateOutlet, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './prescription-distance.component.html',
  styleUrl: './prescription-distance.component.scss',
})
export class PrescriptionDistanceComponent implements OnInit {
  private admin = inject(AdminService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  readonly refuses = signal<ProduitPrescriptionDistanceView[]>([]);
  readonly resultats = signal<ProduitPrescriptionDistanceView[] | null>(null);
  readonly chargement = signal(true);
  readonly enCours = signal(false);
  /** Le produit et le geste dont on ecrit le motif. */
  readonly geste = signal<{ id: string; geste: Geste } | null>(null);

  recherche = '';
  motif = '';

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.admin.interditsADistance().subscribe({
      next: (r) => { this.refuses.set(r.data ?? []); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreur(err, 'ADMIN.PRESC_DISTANCE.ERR_CHARGER'); },
    });
  }

  chercher(): void {
    const q = this.recherche.trim();
    if (q.length < 2) { this.resultats.set(null); return; }
    this.admin.rechercherProduitsDistance(q).subscribe({
      next: (r) => this.resultats.set(r.data ?? []),
      error: (err) => this.erreur(err, 'ADMIN.PRESC_DISTANCE.ERR_CHERCHER'),
    });
  }

  ouvrir(p: ProduitPrescriptionDistanceView, geste: Geste): void {
    const courant = this.geste();
    this.motif = '';
    this.geste.set(courant?.id === p.id && courant.geste === geste ? null : { id: p.id, geste });
  }

  estOuvert(p: ProduitPrescriptionDistanceView, geste: Geste): boolean {
    const g = this.geste();
    return g?.id === p.id && g.geste === geste;
  }

  motifValide(): boolean {
    return this.motif.trim().length >= MOTIF_MIN;
  }

  confirmer(p: ProduitPrescriptionDistanceView): void {
    const g = this.geste();
    if (!g || g.id !== p.id || this.enCours() || !this.motifValide()) return;
    const motif = this.motif.trim();
    const appel =
      g.geste === 'INTERDIRE' ? this.admin.interdireADistance(p.id, motif)
      : g.geste === 'RETIRER' ? this.admin.retirerInterditADistance(p.id, motif)
      : this.admin.definirReglemente(p.id, g.geste === 'COCHER', motif);
    this.enCours.set(true);
    appel.subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.geste.set(null);
        this.motif = '';
        const maj = r.data;
        if (maj) this.resultats.update((l) => l?.map((x) => (x.id === maj.id ? maj : x)) ?? l);
        this.toastr.success(this.i18n.t('ADMIN.PRESC_DISTANCE.OK_' + g.geste), this.i18n.t('COMMON.SUCCESS'));
        this.charger();
      },
      error: (err) => { this.enCours.set(false); this.erreur(err, 'ADMIN.PRESC_DISTANCE.ERR_GESTE'); },
    });
  }

  description(p: ProduitPrescriptionDistanceView): string {
    return [p.dci, p.forme, p.dosage].filter(Boolean).join(' · ');
  }

  private erreur(err: unknown, cle: string): void {
    const e = err as { status?: number; error?: { error?: string } } | null;
    this.toastr.error(
      e?.status === 0 ? this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE') : e?.error?.error ?? this.i18n.t(cle),
      this.i18n.t('COMMON.ERROR_TITLE'),
    );
  }
}
