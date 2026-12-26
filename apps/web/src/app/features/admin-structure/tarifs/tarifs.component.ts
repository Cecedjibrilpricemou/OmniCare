// features/admin-structure/tarifs — les prix de l'etablissement (l'argent
// des cliniques, lot 1, 2026-12-02). Les regles de caisse ont leur page
// depuis le lot A (2026-12-15) : regles-caisse.
//
// **C'est l'administrateur qui decide** : le prix de chaque acte. Un acte se desactive, il ne se supprime pas ; son prix sera
// fige sur chaque facture, le changer ici ne touche pas au passe.
import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  CATEGORIES_ACTE,
  SPECIALITES_MEDICALES,
  type ActeTarifeView,
  type ApiResponse,
  type CategorieActe,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

/**
 * Les actes les plus courants, proposes a la saisie. Ce sont des donnees (le
 * nom enregistre), pas des libelles d'interface ; le prix reste a fixer.
 */
export const ACTES_COURANTS: Record<CategorieActe, string[]> = {
  CONSULTATION: ['Consultation de médecine générale', 'Consultation spécialiste', 'Consultation de contrôle', 'Consultation prénatale'],
  SOIN: ['Pansement simple', 'Injection', 'Perfusion', 'Suture', 'Prise de sang'],
  URGENCE: ['Consultation d’urgence', 'Consultation de nuit', 'Consultation du week-end'],
  ACCOUCHEMENT: ['Accouchement normal', 'Césarienne'],
  CHIRURGIE: ['Petite chirurgie', 'Circoncision'],
  IMAGERIE: ['Échographie', 'Radiographie'],
  AUTRE: ['Certificat médical', 'Carnet de santé'],
};

type LigneActe = ActeTarifeView & { prixSaisi: number | null };

@Component({
  selector: 'app-admin-tarifs',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, RouterLink, TranslatePipe],
  templateUrl: './tarifs.component.html',
  styleUrl: './tarifs.component.scss',
})
export class TarifsComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);
  private readonly auth = inject(AuthService);

  /** Lot T2 : la consultation en ligne se regle par le responsable seul. */
  readonly estResponsable = computed(() => this.auth.currentUser()?.role === 'ADMIN_STRUCTURE');

  readonly categories = CATEGORIES_ACTE;
  readonly specialites = SPECIALITES_MEDICALES;

  readonly chargement = signal(true);
  readonly enCours = signal(false);

  // ── Les prix ──────────────────────────────────────────────────────
  readonly actes = signal<LigneActe[]>([]);
  readonly recherche = signal('');
  readonly nouveauLibelle = signal('');
  readonly nouvelleCategorie = signal<CategorieActe>('CONSULTATION');
  readonly nouvelleSpecialite = signal('');
  readonly nouveauPrix = signal<number | null>(null);

  readonly peutAjouter = computed(() =>
    !this.enCours() && this.nouveauLibelle().trim().length >= 2 && Number.isInteger(this.nouveauPrix()) && (this.nouveauPrix() ?? 0) > 0);

  /** Les suggestions de la categorie choisie, sauf celles deja declarees. */
  readonly suggestions = computed(() => {
    const deja = new Set(this.actes().map((a) => a.libelle.toLocaleLowerCase('fr')));
    return ACTES_COURANTS[this.nouvelleCategorie()].filter((n) => !deja.has(n.toLocaleLowerCase('fr')));
  });

  /** Les actes, rangés par categorie, filtres par la recherche. */
  readonly parCategorie = computed(() => {
    const q = this.recherche().trim().toLocaleLowerCase('fr');
    const actes = this.actes().filter((a) => !q || a.libelle.toLocaleLowerCase('fr').includes(q));
    return this.categories
      .map((categorie) => ({ categorie, actes: actes.filter((a) => a.categorie === categorie) }))
      .filter((g) => g.actes.length > 0);
  });

  ngOnInit(): void {
    this.api.get<ApiResponse<ActeTarifeView[]>>('/admin-structure/tarifs').subscribe({
      next: (r) => {
        this.actes.set((r.data ?? []).map((a) => ({ ...a, prixSaisi: a.prixGnf })));
        this.chargement.set(false);
      },
      error: () => {
        this.chargement.set(false);
        this.toastr.error(this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  choisirSuggestion(libelle: string): void {
    this.nouveauLibelle.set(libelle);
  }

  ajouter(): void {
    if (!this.peutAjouter()) return;
    this.enCours.set(true);
    this.api.post<ApiResponse<ActeTarifeView>>('/admin-structure/tarifs', {
      libelle: this.nouveauLibelle().trim(),
      categorie: this.nouvelleCategorie(),
      specialite: this.nouvelleSpecialite() || null,
      prixGnf: this.nouveauPrix(),
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.actes.update((a) => [...a, { ...r.data!, prixSaisi: r.data!.prixGnf }]);
        this.nouveauLibelle.set('');
        this.nouveauPrix.set(null);
        this.toastr.success(this.i18n.t('ADMIN_STRUCTURE.TARIFS.AJOUT_OK'));
      },
      error: (e) => this.erreur(e),
    });
  }

  prixChange(a: LigneActe): boolean {
    return a.prixSaisi !== a.prixGnf && Number.isInteger(a.prixSaisi) && (a.prixSaisi ?? 0) > 0;
  }

  enregistrerPrix(a: LigneActe): void {
    if (!this.prixChange(a) || this.enCours()) return;
    this.modifier(a, { prixGnf: a.prixSaisi }, 'ADMIN_STRUCTURE.TARIFS.PRIX_OK');
  }

  basculerActif(a: LigneActe): void {
    if (this.enCours()) return;
    this.modifier(a, { actif: !a.actif }, a.actif ? 'ADMIN_STRUCTURE.TARIFS.DESACTIVE_OK' : 'ADMIN_STRUCTURE.TARIFS.REACTIVE_OK');
  }

  libelleSpecialite(s: string | null): string {
    return s ? this.i18n.t(`SPECIALITE.${s}`) : this.i18n.t('ADMIN_STRUCTURE.TARIFS.TOUTES');
  }

  private modifier(a: LigneActe, dto: Record<string, unknown>, cleOk: string): void {
    this.enCours.set(true);
    this.api.patch<ApiResponse<ActeTarifeView>>(`/admin-structure/tarifs/${a.id}`, dto).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.actes.update((l) => l.map((x) => (x.id === a.id ? { ...r.data!, prixSaisi: r.data!.prixGnf } : x)));
        this.toastr.success(this.i18n.t(cleOk));
      },
      error: (e) => this.erreur(e),
    });
  }

  private erreur(e: unknown): void {
    this.enCours.set(false);
    const r = e as { error?: { error?: string; message?: string } };
    this.toastr.error(r?.error?.error ?? r?.error?.message ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
