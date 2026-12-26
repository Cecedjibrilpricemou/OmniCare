// features/pharmacien/inventaire — PH2 (2026-12-26) : l'inventaire de l'officine.
// Ouvrir une feuille (toute la pharmacie, un rayon ou une categorie), saisir le
// compte (un motif pour chaque ecart), puis le titulaire valide ou annule.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import type {
  CategorieProduit, InventaireResumeView, InventaireView, LigneInventaireView, PerimetreInventaire, RayonOfficineView,
} from '@baobaoheath/shared-types';
import { AuthService } from '../../../core/services/auth.service';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { CategorieProduitPipe } from '../../../shared/pipes/categorie-produit.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

/** La saisie d'une ligne, avant l'envoi. */
export type Saisie = { quantite: number | null; motif: string };

/** Les lignes modifiees a envoyer ; l'ecart sans motif est signale. */
export function lignesAEnvoyer(detail: LigneInventaireView[], saisies: Record<string, Saisie>): { lignes: { idLigne: string; quantiteComptee: number | null; motifEcart?: string }[]; sansMotif: string[] } {
  const lignes: { idLigne: string; quantiteComptee: number | null; motifEcart?: string }[] = [];
  const sansMotif: string[] = [];
  for (const l of detail) {
    const s = saisies[l.id];
    if (!s) continue;
    const q = s.quantite === null || (s.quantite as unknown) === '' ? null : Number(s.quantite);
    if (q === l.quantiteComptee && (s.motif.trim() || null) === (l.motifEcart ?? null)) continue;
    if (q !== null && q !== l.quantiteFigee && s.motif.trim().length < 3) sansMotif.push(l.produit);
    lignes.push({ idLigne: l.id, quantiteComptee: q, ...(q !== null && q !== l.quantiteFigee ? { motifEcart: s.motif.trim() } : {}) });
  }
  return { lignes, sansMotif };
}

@Component({
  selector: 'app-inventaire',
  standalone: true,
  imports: [CategorieProduitPipe, DatePipe, DecimalPipe, FormsModule, TranslatePipe],
  templateUrl: './inventaire.component.html',
  styleUrl: './inventaire.component.scss',
})
export class InventaireComponent implements OnInit {
  private readonly service = inject(PharmacienService);
  private readonly auth = inject(AuthService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly categories: CategorieProduit[] = ['MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE'];
  readonly estTitulaire = computed(() => this.auth.currentUser()?.roleOfficine === 'TITULAIRE');
  readonly peutOuvrir = computed(() => ['TITULAIRE', 'ADJOINT'].includes(this.auth.currentUser()?.roleOfficine ?? ''));

  readonly chargement = signal(true);
  readonly enCours = signal(false);
  readonly ouvert = signal<InventaireView | null>(null);
  readonly historique = signal<InventaireResumeView[]>([]);
  readonly rayons = signal<RayonOfficineView[]>([]);
  readonly perimetre = signal<PerimetreInventaire>('TOUT');
  readonly valeur = signal('');
  readonly filtre = signal('');
  readonly confirmer = signal<'VALIDER' | 'ANNULER' | null>(null);
  saisies: Record<string, Saisie> = {};

  readonly lignesVisibles = computed(() => {
    const f = this.filtre().trim().toLowerCase();
    const d = this.ouvert()?.detail ?? [];
    return f ? d.filter((l) => l.produit.toLowerCase().includes(f) || (l.numeroLot ?? '').toLowerCase().includes(f)) : d;
  });

  ngOnInit(): void {
    this.charger();
    this.service.getRayons().subscribe({ next: (r) => this.rayons.set(r.data ?? []), error: () => undefined });
  }

  charger(): void {
    this.service.inventaires().subscribe({
      next: (r) => { this.poser(r.data?.ouvert ?? null); this.historique.set(r.data?.historique ?? []); this.chargement.set(false); },
      error: () => this.chargement.set(false),
    });
  }

  private poser(v: InventaireView | null): void {
    this.ouvert.set(v);
    this.saisies = {};
    for (const l of v?.detail ?? []) this.saisies[l.id] = { quantite: l.quantiteComptee, motif: l.motifEcart ?? '' };
  }

  ecartDe(l: LigneInventaireView): number | null {
    const s = this.saisies[l.id];
    if (!s || s.quantite === null || (s.quantite as unknown) === '') return null;
    return Number(s.quantite) - l.quantiteFigee;
  }

  ouvrir(): void {
    if (this.enCours()) return;
    if (this.perimetre() !== 'TOUT' && !this.valeur()) return;
    this.enCours.set(true);
    this.service.ouvrirInventaire({ perimetre: this.perimetre(), ...(this.perimetre() !== 'TOUT' ? { valeur: this.valeur() } : {}) }).subscribe({
      next: (r) => { this.enCours.set(false); this.poser(r.data ?? null); this.toastr.success(this.i18n.t('PHARMACIEN.INVENTAIRE.OUVERT')); },
      error: (e) => this.erreur(e),
    });
  }

  enregistrer(): void {
    const v = this.ouvert(); if (!v || this.enCours()) return;
    const { lignes, sansMotif } = lignesAEnvoyer(v.detail, this.saisies);
    if (sansMotif.length > 0) { this.toastr.error(this.i18n.t('PHARMACIEN.INVENTAIRE.MOTIF_MANQUANT', { produit: sansMotif[0]! })); return; }
    if (lignes.length === 0) { this.toastr.info(this.i18n.t('PHARMACIEN.INVENTAIRE.RIEN_A_ENREGISTRER')); return; }
    this.enCours.set(true);
    this.service.compterInventaire(v.id, { lignes }).subscribe({
      next: (r) => { this.enCours.set(false); this.poser(r.data ?? null); this.toastr.success(this.i18n.t('PHARMACIEN.INVENTAIRE.ENREGISTRE')); },
      error: (e) => this.erreur(e),
    });
  }

  cloturer(action: 'VALIDER' | 'ANNULER'): void {
    const v = this.ouvert(); if (!v || this.enCours()) return;
    this.enCours.set(true);
    const obs = action === 'VALIDER' ? this.service.validerInventaire(v.id) : this.service.annulerInventaire(v.id);
    obs.subscribe({
      next: () => {
        this.enCours.set(false); this.confirmer.set(null);
        this.toastr.success(this.i18n.t(action === 'VALIDER' ? 'PHARMACIEN.INVENTAIRE.VALIDE' : 'PHARMACIEN.INVENTAIRE.ANNULE'));
        this.charger();
      },
      error: (e) => this.erreur(e),
    });
  }

  private erreur(e: { error?: { message?: string; error?: string } }): void {
    this.enCours.set(false);
    this.toastr.error(e?.error?.message ?? e?.error?.error ?? this.i18n.t('COMMON.ERROR'));
  }
}
