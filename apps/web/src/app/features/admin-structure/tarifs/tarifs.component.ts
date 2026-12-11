// features/admin-structure/tarifs — les prix et les regles de caisse de
// l'etablissement (l'argent des cliniques, lot 1, 2026-12-02).
//
// **C'est l'administrateur qui decide** : le prix de chaque acte, et quand et
// comment on paie. Un acte se desactive, il ne se supprime pas ; son prix sera
// fige sur chaque facture, le changer ici ne touche pas au passe.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import {
  CATEGORIES_ACTE,
  SPECIALITES_MEDICALES,
  type ActeTarifeView,
  type ApiResponse,
  type CategorieActe,
  type ModePaiement,
  type ReglesCaisseView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { ReglagesTeleconsultationComponent } from './teleconsultation/reglages-teleconsultation.component';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

export const MODES_PAIEMENT: ModePaiement[] = ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'];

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
  imports: [FormsModule, MatButtonModule, TranslatePipe, ReglagesTeleconsultationComponent],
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
  readonly modes = MODES_PAIEMENT;

  readonly chargement = signal(true);
  readonly enCours = signal(false);

  // ── Comment on paie ──────────────────────────────────────────────
  readonly paiementAvant = signal(true);
  readonly modesAcceptes = signal<ModePaiement[]>([...MODES_PAIEMENT]);
  readonly plafondRemise = signal<number | null>(0);
  /** Lot 7c : la caution demandee a l'hospitalisation ; 0, pas de caution. */
  readonly caution = signal<number | null>(0);
  readonly reglesValides = computed(() => {
    const p = this.plafondRemise();
    const c = this.caution();
    return this.modesAcceptes().length > 0 && p !== null && Number.isInteger(p) && p >= 0 && p <= 100
      && c !== null && Number.isInteger(c) && c >= 0;
  });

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
    this.api.get<ApiResponse<ReglesCaisseView>>('/admin-structure/regles-caisse').subscribe({
      next: (r) => {
        if (!r.data) return;
        this.paiementAvant.set(r.data.paiementAvantConsultation);
        this.modesAcceptes.set(r.data.modesAcceptes);
        this.plafondRemise.set(r.data.plafondRemisePourcent);
        this.caution.set(r.data.cautionHospitalisationGnf ?? 0);
      },
    });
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

  basculerMode(mode: ModePaiement, coche: boolean): void {
    this.modesAcceptes.update((m) => (coche ? [...new Set([...m, mode])] : m.filter((x) => x !== mode)));
  }

  enregistrerRegles(): void {
    if (!this.reglesValides() || this.enCours()) return;
    this.enCours.set(true);
    const dto: ReglesCaisseView = {
      paiementAvantConsultation: this.paiementAvant(),
      modesAcceptes: this.modes.filter((m) => this.modesAcceptes().includes(m)),
      plafondRemisePourcent: this.plafondRemise()!,
      cautionHospitalisationGnf: this.caution()!,
    };
    this.api.put<ApiResponse<ReglesCaisseView>>('/admin-structure/regles-caisse', dto).subscribe({
      next: () => { this.enCours.set(false); this.toastr.success(this.i18n.t('ADMIN_STRUCTURE.TARIFS.REGLES_OK')); },
      error: (e) => this.erreur(e),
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
