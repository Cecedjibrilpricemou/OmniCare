// features/admin-structure/chambres — les categories de chambre, les chambres
// et leurs lits (l'argent des cliniques, lot 6a, 2026-12-04).
//
// **L'administrateur nomme lui-meme ses categories** (« VIP », « Salle
// commune »...) et leur prix par nuit. Puis il cree ses chambres - un numero,
// un service, une categorie, hommes, femmes ou mixte - avec leurs lits A, B,
// C. Rien ne se supprime : tout se desactive, pour que les sejours passes
// restent lisibles.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { Observable } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import type {
  ApiResponse,
  CategorieChambreView,
  ChambreView,
  EtatLit,
  GenreChambre,
  LitView,
  ServiceHospitalierView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { messageDErreur } from '../../../shared/utils/erreur-http';
import { ErreurChargementComponent } from '../../../shared/components/erreur-chargement/erreur-chargement.component';

/** Proposees en un clic la premiere fois ; l'administrateur tape les siennes s'il veut. */
export const CATEGORIES_SUGGEREES = ['Commune', 'Individuelle', 'VIP'];
export const GENRES: GenreChambre[] = ['MIXTE', 'HOMMES', 'FEMMES'];

interface GroupeService { cle: string; nom: string | null; chambres: ChambreView[] }

@Component({
  selector: 'app-admin-chambres',
  standalone: true,
  imports: [DecimalPipe, FormsModule, MatButtonModule, TranslatePipe, ErreurChargementComponent],
  templateUrl: './chambres.component.html',
  styleUrl: './chambres.component.scss',
})
export class ChambresComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly genres = GENRES;
  readonly chargement = signal(true);
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  readonly enCours = signal(false);
  readonly categories = signal<CategorieChambreView[]>([]);
  readonly chambres = signal<ChambreView[]>([]);
  readonly services = signal<ServiceHospitalierView[]>([]);

  // ── Nouvelle categorie ────────────────────────────────────────────
  readonly nomCategorie = signal('');
  readonly prixCategorie = signal<number | null>(null);
  readonly descriptionCategorie = signal('');
  readonly suggestions = computed(() => {
    const prises = new Set(this.categories().map((c) => c.nom.toLowerCase()));
    return CATEGORIES_SUGGEREES.filter((n) => !prises.has(n.toLowerCase()));
  });
  /** La categorie en cours de modification, et ses valeurs. */
  readonly enEdition = signal<string | null>(null);
  readonly editionNom = signal('');
  readonly editionPrix = signal<number | null>(null);
  readonly editionDescription = signal('');
  readonly categoriesActives = computed(() => this.categories().filter((c) => c.actif));

  // ── Nouvelle chambre ──────────────────────────────────────────────
  readonly numero = signal('');
  readonly idCategorie = signal('');
  readonly idService = signal('');
  readonly genre = signal<GenreChambre>('MIXTE');
  readonly nombreLits = signal<number | null>(2);
  /** La chambre en cours de modification. */
  readonly chambreEditee = signal<string | null>(null);
  readonly editionNumero = signal('');
  readonly editionCategorie = signal('');
  readonly editionService = signal('');
  readonly editionGenre = signal<GenreChambre>('MIXTE');
  /** Le lit choisi, et le motif s'il passe hors service. */
  readonly litChoisi = signal<{ chambre: ChambreView; lit: LitView } | null>(null);
  readonly motifHorsService = signal('');

  /** Les chambres rangees par service ; celles sans service a la fin. */
  readonly parService = computed<GroupeService[]>(() => {
    const groupes = new Map<string, GroupeService>();
    for (const c of this.chambres()) {
      const cle = c.service?.id ?? '';
      if (!groupes.has(cle)) groupes.set(cle, { cle, nom: c.service?.nom ?? null, chambres: [] });
      groupes.get(cle)!.chambres.push(c);
    }
    return [...groupes.values()].sort((a, b) => (a.nom === null ? 1 : b.nom === null ? -1 : a.nom.localeCompare(b.nom, 'fr')));
  });

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreurChargement.set(null);
    this.api.get<ApiResponse<CategorieChambreView[]>>('/admin-structure/categories-chambre').subscribe({
      next: (r) => {
        this.categories.set(r.data ?? []);
        if (!this.idCategorie()) this.idCategorie.set(this.categoriesActives()[0]?.id ?? '');
      },
    });
    this.api.get<ApiResponse<ServiceHospitalierView[]>>('/admin-structure/services').subscribe({
      next: (r) => this.services.set((r.data ?? []).filter((s) => s.actif)),
    });
    this.api.get<ApiResponse<ChambreView[]>>('/admin-structure/chambres').subscribe({
      next: (r) => { this.chambres.set(r.data ?? []); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreurChargement.set(messageDErreur(err, this.i18n)); },
    });
  }

  libelleGenre(g: GenreChambre): string {
    return this.i18n.t(`ADMIN_STRUCTURE.CHAMBRES.GENRE_${g}`);
  }

  libelleEtat(e: EtatLit): string {
    return this.i18n.t(`ADMIN_STRUCTURE.CHAMBRES.ETAT_${e}`);
  }

  // ── Categories ────────────────────────────────────────────────────
  choisirSuggestion(nom: string): void {
    this.nomCategorie.set(nom);
  }

  peutCreerCategorie(): boolean {
    const p = this.prixCategorie();
    return !this.enCours() && this.nomCategorie().trim().length >= 2 && p !== null && Number.isInteger(p) && p >= 0;
  }

  creerCategorie(): void {
    if (!this.peutCreerCategorie()) return;
    this.envoyer(this.api.post<ApiResponse<CategorieChambreView>>('/admin-structure/categories-chambre', {
      nom: this.nomCategorie().trim(), prixNuitGnf: this.prixCategorie(), description: this.descriptionCategorie().trim() || null,
    }), (c) => {
      this.categories.update((l) => [...l, c]);
      if (!this.idCategorie()) this.idCategorie.set(c.id);
      this.nomCategorie.set(''); this.prixCategorie.set(null); this.descriptionCategorie.set('');
      this.toastr.success(this.i18n.t('ADMIN_STRUCTURE.CHAMBRES.CATEGORIE_CREEE'));
    });
  }

  editerCategorie(c: CategorieChambreView): void {
    this.enEdition.set(c.id);
    this.editionNom.set(c.nom);
    this.editionPrix.set(c.prixNuitGnf);
    this.editionDescription.set(c.description ?? '');
  }

  enregistrerCategorie(c: CategorieChambreView): void {
    const prix = this.editionPrix();
    if (this.enCours() || this.editionNom().trim().length < 2 || prix === null || !Number.isInteger(prix) || prix < 0) return;
    this.envoyer(this.api.patch<ApiResponse<CategorieChambreView>>(`/admin-structure/categories-chambre/${c.id}`, {
      nom: this.editionNom().trim(), prixNuitGnf: prix, description: this.editionDescription().trim() || null,
    }), (maj) => { this.remplacerCategorie(maj); this.enEdition.set(null); this.rechargerChambres(); });
  }

  basculerCategorie(c: CategorieChambreView): void {
    this.envoyer(this.api.patch<ApiResponse<CategorieChambreView>>(`/admin-structure/categories-chambre/${c.id}`, { actif: !c.actif }),
      (maj) => this.remplacerCategorie(maj));
  }

  private remplacerCategorie(maj: CategorieChambreView): void {
    this.categories.update((l) => l.map((x) => (x.id === maj.id ? maj : x)));
  }

  // ── Chambres ──────────────────────────────────────────────────────
  peutCreerChambre(): boolean {
    const n = this.nombreLits();
    return !this.enCours() && this.numero().trim().length >= 1 && !!this.idCategorie() && n !== null && Number.isInteger(n) && n >= 1 && n <= 26;
  }

  creerChambre(): void {
    if (!this.peutCreerChambre()) return;
    this.envoyer(this.api.post<ApiResponse<ChambreView>>('/admin-structure/chambres', {
      numero: this.numero().trim(), idCategorie: this.idCategorie(), idService: this.idService() || null,
      genre: this.genre(), nombreLits: this.nombreLits(),
    }), (c) => {
      this.chambres.update((l) => [...l, c]);
      this.numero.set('');
      this.toastr.success(this.i18n.t('ADMIN_STRUCTURE.CHAMBRES.CHAMBRE_CREEE', { numero: c.numero }));
      this.rechargerCategories();
    });
  }

  editerChambre(c: ChambreView): void {
    this.chambreEditee.set(c.id);
    this.editionNumero.set(c.numero);
    this.editionCategorie.set(c.categorie.id);
    this.editionService.set(c.service?.id ?? '');
    this.editionGenre.set(c.genre);
  }

  enregistrerChambre(c: ChambreView): void {
    if (this.enCours() || this.editionNumero().trim().length < 1) return;
    this.envoyer(this.api.patch<ApiResponse<ChambreView>>(`/admin-structure/chambres/${c.id}`, {
      numero: this.editionNumero().trim(), idCategorie: this.editionCategorie(), idService: this.editionService() || null, genre: this.editionGenre(),
    }), (maj) => { this.remplacerChambre(maj); this.chambreEditee.set(null); this.rechargerCategories(); });
  }

  basculerChambre(c: ChambreView): void {
    this.envoyer(this.api.patch<ApiResponse<ChambreView>>(`/admin-structure/chambres/${c.id}`, { actif: !c.actif }),
      (maj) => { this.remplacerChambre(maj); this.rechargerCategories(); });
  }

  ajouterLit(c: ChambreView): void {
    this.envoyer(this.api.post<ApiResponse<ChambreView>>(`/admin-structure/chambres/${c.id}/lits`, {}), (maj) => this.remplacerChambre(maj));
  }

  // ── Lits ──────────────────────────────────────────────────────────
  choisirLit(chambre: ChambreView, lit: LitView): void {
    const deja = this.litChoisi()?.lit.id === lit.id;
    this.litChoisi.set(deja ? null : { chambre, lit });
    this.motifHorsService.set('');
  }

  mettreHorsService(): void {
    const choix = this.litChoisi();
    if (!choix || this.motifHorsService().trim().length < 3) return;
    this.modifierLit(choix.lit, { etat: 'HORS_SERVICE', motif: this.motifHorsService().trim() });
  }

  remettreEnService(): void {
    const choix = this.litChoisi();
    if (choix) this.modifierLit(choix.lit, { etat: 'LIBRE' });
  }

  basculerLit(): void {
    const choix = this.litChoisi();
    if (choix) this.modifierLit(choix.lit, { actif: !choix.lit.actif });
  }

  private modifierLit(lit: LitView, corps: Record<string, unknown>): void {
    this.envoyer(this.api.patch<ApiResponse<ChambreView>>(`/admin-structure/lits/${lit.id}`, corps), (maj) => {
      this.remplacerChambre(maj);
      this.litChoisi.set(null);
    });
  }

  private remplacerChambre(maj: ChambreView): void {
    this.chambres.update((l) => l.map((x) => (x.id === maj.id ? maj : x)));
  }

  private rechargerCategories(): void {
    this.api.get<ApiResponse<CategorieChambreView[]>>('/admin-structure/categories-chambre').subscribe({ next: (r) => this.categories.set(r.data ?? []) });
  }

  private rechargerChambres(): void {
    this.api.get<ApiResponse<ChambreView[]>>('/admin-structure/chambres').subscribe({ next: (r) => this.chambres.set(r.data ?? []) });
  }

  private envoyer<T>(requete: Observable<ApiResponse<T>>, ok: (data: T) => void): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    requete.subscribe({
      next: (r) => { this.enCours.set(false); if (r.data) ok(r.data); },
      error: (e) => {
        this.enCours.set(false);
        const r = e as { error?: { error?: string } };
        this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
