// features/pharmacien/palmares/palmares.component.ts
// Le palmares des ventes de l'officine (2026-11-28) : ce qui se vend le plus,
// ce qui rapporte le plus, ce qui se vend le moins, et ce qui dort en rayon.
//
// Sur une semaine, un mois ou trois mois, par famille et par rayon. Compte ce
// qui est sorti contre de l'argent : comptoir paye et ordonnances delivrees
// (voir palmares-ventes.service cote API). Reserve au titulaire et a
// l'adjoint, comme l'API : il dit ce que gagne l'officine.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import type { CategorieProduit, LignePalmaresView, PalmaresVentesView, RayonOfficineView } from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { CategorieProduitPipe } from '../../../shared/pipes/categorie-produit.pipe';
import { QuantiteUnitePipe } from '../../../shared/pipes/quantite-unite.pipe';
import { ColonneExport, ExportListeComponent } from '../../../shared/components/export-liste/export-liste.component';

export const PERIODES = [7, 30, 90] as const;
export type Periode = (typeof PERIODES)[number];

const FAMILLES: CategorieProduit[] = [
  'MEDICAMENT', 'LAIT_INFANTILE', 'COMPLEMENT_ALIMENTAIRE', 'COSMETIQUE', 'HYGIENE', 'PARAPHARMACIE', 'DISPOSITIF_MEDICAL', 'AUTRE',
];

/** Un classement affiche : sa ligne de titre, ses lignes, et ce que mesure la barre. */
export interface Classement {
  cle: 'PLUS_VENDUS' | 'PLUS_RENTABLES' | 'MOINS_VENDUS';
  icone: string;
  lignes: LignePalmaresView[];
  mesure: 'quantite' | 'argent';
  /** La valeur qui remplit toute la barre : la meme pour les deux classements en quantite. */
  max: number;
}

@Component({
  selector: 'app-pharmacien-palmares',
  standalone: true,
  imports: [FormsModule, MatFormFieldModule, MatSelectModule, TranslatePipe, CategorieProduitPipe, QuantiteUnitePipe, ExportListeComponent],
  templateUrl: './palmares.component.html',
  styleUrl: './palmares.component.scss',
})
export class PalmaresComponent implements OnInit {
  private readonly pharmacien = inject(PharmacienService);

  readonly periodes = PERIODES;
  readonly familles = FAMILLES;
  readonly jours = signal<Periode>(30);
  readonly famille = signal<CategorieProduit | ''>('');
  /** '' : tous ; 'SANS' : les produits sans rayon ; sinon l'id d'un rayon. */
  readonly rayon = signal('');
  readonly rayons = signal<RayonOfficineView[]>([]);

  readonly palmares = signal<PalmaresVentesView | null>(null);
  readonly chargement = signal(true);
  readonly erreur = signal(false);

  /** Les rayons proposes : ceux de la famille choisie, s'il y en a une. */
  readonly rayonsProposes = computed(() => {
    const f = this.famille();
    return this.rayons().filter((r) => !f || r.categorie === f);
  });

  readonly classements = computed<Classement[]>(() => {
    const p = this.palmares();
    if (!p) return [];
    // Les deux classements en quantite partagent l'echelle du plus vendu : une
    // barre courte chez les moins vendus dit vraiment « peu », pas « le
    // premier d'une liste de petits ».
    const maxQuantite = Math.max(1, ...p.plusVendus.map((l) => l.quantiteVendue));
    const maxArgent = Math.max(1, ...p.plusRentables.map((l) => l.chiffreGnf));
    return [
      { cle: 'PLUS_VENDUS', icone: 'pi-arrow-up', lignes: p.plusVendus, mesure: 'quantite', max: maxQuantite },
      { cle: 'PLUS_RENTABLES', icone: 'pi-wallet', lignes: p.plusRentables, mesure: 'argent', max: maxArgent },
      { cle: 'MOINS_VENDUS', icone: 'pi-arrow-down', lignes: p.moinsVendus, mesure: 'quantite', max: maxQuantite },
    ];
  });

  /** Ce qui s'imprime : les produits qui dorment, la liste sur laquelle on agit. */
  readonly colonnesDormants: ColonneExport<LignePalmaresView>[] = [
    { titre: 'EXPORT.COL.PRODUIT', valeur: (l) => l.libelle },
    { titre: 'EXPORT.COL.QUANTITE', valeur: (l) => l.quantiteEnStock, nombre: true },
    { titre: 'EXPORT.COL.UNITE', valeur: (l) => l.unite },
    { titre: 'PHARMACIEN.PALMARES.COL_VALEUR', valeur: (l) => l.valeurStockGnf, nombre: true },
  ];

  ngOnInit(): void {
    this.pharmacien.getRayons().subscribe({ next: (r) => this.rayons.set(r.data ?? []), error: () => {} });
    this.charger();
  }

  choisirPeriode(j: Periode): void {
    if (this.jours() === j) return;
    this.jours.set(j);
    this.charger();
  }

  choisirFamille(f: CategorieProduit | ''): void {
    this.famille.set(f);
    // Un rayon d'une autre famille ne filtrerait plus rien de sense.
    if (this.rayon() && this.rayon() !== 'SANS' && !this.rayonsProposes().some((r) => r.id === this.rayon())) {
      this.rayon.set('');
    }
    this.charger();
  }

  choisirRayon(id: string): void {
    this.rayon.set(id);
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set(false);
    this.pharmacien.getPalmares({
      jours: this.jours(),
      categorie: this.famille() || undefined,
      idRayon: this.rayon() || undefined,
    }).subscribe({
      next: (r) => {
        this.palmares.set(r.data ?? null);
        this.chargement.set(false);
      },
      error: () => {
        this.erreur.set(true);
        this.chargement.set(false);
      },
    });
  }

  /** La longueur de la barre, en pourcentage ; jamais moins qu'un trait visible. */
  largeur(l: LignePalmaresView, c: Classement): number {
    const valeur = c.mesure === 'argent' ? l.chiffreGnf : l.quantiteVendue;
    return Math.max(2, Math.round((valeur / c.max) * 100));
  }

  montant(n: number): string {
    return new Intl.NumberFormat('fr-GN', { maximumFractionDigits: 0 }).format(n) + ' GNF';
  }

  /** « Rayon · comprime 500 mg » : de quoi reconnaitre le produit d'un coup d'oeil. */
  sousLigne(l: LignePalmaresView): string {
    return [l.detail, l.rayon].filter(Boolean).join(' · ');
  }
}
