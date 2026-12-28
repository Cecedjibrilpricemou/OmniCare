// features/landing/landing.component.ts
// Page d'accueil publique : hero, chiffres de la plateforme, trois etapes,
// structures de sante (carrousel automatique), appel a l'action, contact.
import { lienConnexionPro } from '../../core/espace/lien-espace-pro';
import { LIEN_EDITEUR } from '../../core/services/referencement.service';
import { Component, inject, OnInit, computed, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import type { StructurePubliqueView, SuggestionRechercheView } from '@baobaoheath/shared-types';
import { SuggestionsRechercheComponent } from '../../shared/components/suggestions-recherche/suggestions-recherche.component';
import { I18nService } from '../../shared/services/i18n.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { TexteRicheComponent } from '../../shared/components/texte-riche/texte-riche.component';
import { ApiService } from '../../core/services/api.service';
import { PlateformeService } from '../../shared/services/plateforme.service';
import { HowItWorksComponent } from './components/how-it-works/how-it-works.component';
import { ContactComponent } from './components/contact/contact.component';
import { BrandComponent } from '../../shared/components/brand/brand.component';
import { PublicNavComponent } from '../../shared/components/public-nav/public-nav.component';

interface PublicStats {
  patients: number;
  consultations: number;
  asc: number;
  structures: number;
}

const ICONES_TYPE: Record<string, string> = {
  POSTE: 'pi-home',
  CENTRE: 'pi-building',
  HOPITAL_PREF: 'pi-building-columns',
  HOPITAL_REG: 'pi-building-columns',
  CHU: 'pi-building-columns',
  CLINIQUE: 'pi-heart',
  PHARMACIE: 'pi-shopping-bag',
};

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [BrandComponent, PublicNavComponent, RouterLink, CommonModule, FormsModule, TranslatePipe, TexteRicheComponent, HowItWorksComponent, ContactComponent, SuggestionsRechercheComponent],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.scss'
})
export class LandingComponent implements OnInit {
  readonly plateforme   = inject(PlateformeService);
  /** Au front-office, la connexion des professionnels est dans leur espace (V2). */
  readonly connexionPro = lienConnexionPro();
  readonly lienEditeur = LIEN_EDITEUR;
  private i18nService  = inject(I18nService);
  private api          = inject(ApiService);
  private router       = inject(Router);

  // ── Chiffres de la plateforme (GET /stats/public) ───────────────────
  private platformStats = signal<PublicStats | null>(null);

  /**
   * **Le bandeau disparait tant qu'il n'a pas de chiffres.**
   *
   * Il affichait quatre tirets quand l'API ne repondait pas — et c'est ce que
   * voyait un visiteur arrivant pendant une coupure, ou sur un reseau trop
   * lent pour que l'appel aboutisse. Une bande verte de tirets donne l'air
   * casse ; la page se lit tres bien sans elle.
   */
  readonly chiffresDisponibles = computed(() => this.platformStats() !== null);

  readonly stats = computed(() => {
    const s = this.platformStats();
    if (!s) return [];
    return [
      { icon: 'pi-users',      value: this.formatCount(s.patients),      labelKey: 'LANDING.STAT_PATIENTS' },
      { icon: 'pi-heart-fill', value: this.formatCount(s.consultations), labelKey: 'LANDING.STAT_CONSULTATIONS' },
      { icon: 'pi-id-card',    value: this.formatCount(s.asc),           labelKey: 'LANDING.STAT_ASC' },
      { icon: 'pi-building',   value: s.structures.toString(),           labelKey: 'LANDING.STAT_STRUCTURES' },
    ];
  });

  // ── Structures de sante (GET /admin-structure/structures/publiques) ──
  structures = signal<StructurePubliqueView[]>([]);
  isLoadingStructures = signal(true);
  recherche = signal('');

  /**
   * Une proposition choisie (2026-12-26) : un produit ouvre la recherche des
   * pharmacies qui l'ont, une pharmacie sa page ; une autre structure reste
   * ici, seule dans la liste des structures.
   */
  choisirSuggestion(s: SuggestionRechercheView): void {
    if (s.type === 'PRODUIT') {
      void this.router.navigate(['/recherche'], { queryParams: { q: s.libelle } });
    } else if (s.typeStructure === 'PHARMACIE' && s.id) {
      void this.router.navigate(['/pharmacie', s.id]);
    } else {
      this.recherche.set(s.libelle);
    }
  }

  /** Filtre client : nom, prefecture, adresse. Vide = toutes. */
  readonly structuresFiltrees = computed(() => {
    const q = this.recherche().trim().toLowerCase();
    const liste = this.structures();
    if (!q) return liste;
    return liste.filter(s =>
      s.nom.toLowerCase().includes(q) ||
      s.prefecture.toLowerCase().includes(q) ||
      (s.adresse ?? '').toLowerCase().includes(q)
    );
  });

  /**
   * Le carrousel defile en boucle par translation CSS : on double la liste
   * pour que la fin rejoigne le debut sans saut. Inutile (et immobile) sous
   * quatre cartes : tout tient a l'ecran.
   */
  readonly piste = computed(() => {
    const liste = this.structuresFiltrees();
    return liste.length > 4 ? [...liste, ...liste] : liste;
  });
  readonly defileAuto = computed(() => this.structuresFiltrees().length > 4);

  ngOnInit(): void {
    this.chargerStats();
    this.chargerStructures();
  }

  private chargerStats(): void {
    this.api.get<{ success: boolean; data: PublicStats }>('/stats/public').subscribe({
      next: (r) => { if (r.success && LandingComponent.statsValides(r.data)) this.platformStats.set(r.data); },
      error: () => { /* les tirets restent */ }
    });
  }

  private chargerStructures(): void {
    this.api.get<{ success: boolean; data: StructurePubliqueView[] }>('/admin-structure/structures/publiques').subscribe({
      next: (r) => { this.structures.set(r.data ?? []); this.isLoadingStructures.set(false); },
      error: () => { this.isLoadingStructures.set(false); }
    });
  }

  /**
   * Une reponse qui n'a pas la forme attendue (liste vide, champ manquant)
   * faisait planter le calcul des chiffres, et l'accueil ne se rafraichissait
   * plus. On ne retient que des chiffres : sinon le bandeau reste masque,
   * comme en cas d'erreur.
   */
  private static statsValides(d: unknown): d is PublicStats {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return false;
    const s = d as Record<string, unknown>;
    return ['patients', 'consultations', 'asc', 'structures']
      .every(k => typeof s[k] === 'number' && Number.isFinite(s[k]));
  }

  private formatCount(n: number): string {
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace('.0', '')}k+`;
    return n > 0 ? `${n}+` : '0';
  }

  iconeType(type: string): string {
    return ICONES_TYPE[type] ?? 'pi-building';
  }

  libelleType(type: string): string {
    return this.i18nService.t(`LANDING.STRUCT_TYPE_${type}`);
  }
}
