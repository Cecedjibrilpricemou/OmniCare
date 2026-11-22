// features/admin/catalogue/catalogue.component.ts
//
// Le catalogue national des medicaments, et son import depuis le registre
// officiel des medicaments autorises (decision du 2026-11-22).
//
// Une pharmacie ne vend que des medicaments autorises : le catalogue national
// en est la liste, chargee une fois par pays puis a chaque mise a jour du
// registre. Les articles d'officine (hygiene, cosmetique...) restent crees par
// les pharmacies elles-memes et ne passent pas par ici.
//
// Le parcours :
//   1. choisir le fichier du registre (Excel ou CSV) ;
//   2. verifier les colonnes, devinees d'apres leurs intitules ;
//   3. **verifier sans rien ecrire** : le serveur dit ligne par ligne ce qu'il
//      creerait, mettrait a jour ou refuserait, avec le numero de ligne du
//      tableur ;
//   4. importer pour de bon. Le bouton n'existe qu'apres une verification
//      faite avec les memes colonnes.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ToastrService } from 'ngx-toastr';
import type { EtatCatalogueView, RapportImportView } from '@baobaoheath/shared-types';

import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import {
  CHAMPS_CATALOGUE,
  type ChampCatalogue,
  type LigneTableur,
  devinerCorrespondance,
  lireTableur,
  trouverEntete,
  versCsvCatalogue,
} from '../../../shared/utils/tableur';

/** Au-dela, le fichier depasse ce que l'API accepte en une fois. */
const TAILLE_CSV_MAX = 2_000_000;

@Component({
  selector: 'app-catalogue-national',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, MatCardModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './catalogue.component.html',
  styleUrl: './catalogue.component.scss',
})
export class CatalogueNationalComponent implements OnInit {
  private admin = inject(AdminService);
  private i18n = inject(I18nService);
  private toastr = inject(ToastrService);

  readonly champs = CHAMPS_CATALOGUE;
  readonly obligatoire: ChampCatalogue = 'libelle';

  etat = signal<EtatCatalogueView | null>(null);

  // ── Le fichier ─────────────────────────────────────────────────────
  nomFichier = signal('');
  lignes = signal<LigneTableur[]>([]);
  indexEntete = signal(0);
  correspondance = signal<Record<ChampCatalogue, number> | null>(null);
  lecture = signal(false);
  erreurFichier = signal('');

  // ── La verification et l'import ───────────────────────────────────
  enCours = signal(false);
  rapport = signal<RapportImportView | null>(null);
  /** Le CSV verifie : l'import n'envoie que celui-la. */
  private csvVerifie = signal<string | null>(null);

  readonly entetes = computed(() => this.lignes()[this.indexEntete()] ?? []);
  readonly nombreLignes = computed(() =>
    this.lignes().slice(this.indexEntete() + 1).filter((l) => l.some((c) => c.trim() !== '')).length,
  );
  readonly csv = computed(() => {
    const corr = this.correspondance();
    return corr ? versCsvCatalogue(this.lignes(), this.indexEntete(), corr) : '';
  });
  readonly peutVerifier = computed(() => !this.enCours() && (this.correspondance()?.libelle ?? -1) >= 0 && this.nombreLignes() > 0);
  /** Importer pour de bon n'a de sens qu'apres une verification sur les memes colonnes. */
  readonly peutImporter = computed(() => {
    const r = this.rapport();
    return !this.enCours() && !!r && r.simulation && this.csvVerifie() === this.csv() && r.creees + r.misesAJour > 0;
  });
  readonly lignesRefusees = computed(() => this.rapport()?.lignes.filter((l) => l.statut === 'REFUSEE') ?? []);

  constructor(iconRegistry: MatIconRegistry) {
    iconRegistry.registerFontClassAlias('pi', 'pi');
  }

  ngOnInit() {
    this.chargerEtat();
  }

  chargerEtat() {
    this.admin.etatCatalogue().subscribe({ next: (r) => this.etat.set(r.data ?? null) });
  }

  async choisirFichier(evenement: Event) {
    const champ = evenement.target as HTMLInputElement;
    const fichier = champ.files?.[0];
    champ.value = '';
    if (!fichier) return;
    this.lecture.set(true);
    this.erreurFichier.set('');
    this.rapport.set(null);
    this.csvVerifie.set(null);
    try {
      const lignes = await lireTableur(fichier);
      const entete = trouverEntete(lignes);
      if (entete < 0) throw new Error(this.i18n.t('ADMIN.CATALOGUE.ERR_VIDE'));
      this.nomFichier.set(fichier.name);
      this.lignes.set(lignes);
      this.indexEntete.set(entete);
      this.correspondance.set(devinerCorrespondance(lignes[entete]!));
    } catch (e: unknown) {
      this.nomFichier.set('');
      this.lignes.set([]);
      this.correspondance.set(null);
      this.erreurFichier.set(e instanceof Error ? e.message : this.i18n.t('ADMIN.CATALOGUE.ERR_LECTURE'));
    } finally {
      this.lecture.set(false);
    }
  }

  /** L'operateur corrige une colonne devinee ; la verification est a refaire. */
  choisirColonne(champ: ChampCatalogue, index: number | string) {
    const corr = this.correspondance();
    if (!corr) return;
    this.correspondance.set({ ...corr, [champ]: Number(index) });
    this.rapport.set(null);
  }

  verifier() {
    this.envoyer(true);
  }

  importer() {
    this.envoyer(false);
  }

  private envoyer(simulation: boolean) {
    const contenu = this.csv();
    if (contenu.length > TAILLE_CSV_MAX) {
      this.toastr.error(this.i18n.t('ADMIN.CATALOGUE.ERR_TROP_GROS'));
      return;
    }
    this.enCours.set(true);
    this.admin.importerCatalogue(contenu, simulation).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.rapport.set(r.data ?? null);
        if (simulation) {
          this.csvVerifie.set(contenu);
        } else {
          this.csvVerifie.set(null);
          this.toastr.success(this.i18n.t('ADMIN.CATALOGUE.IMPORT_OK', { creees: r.data?.creees ?? 0, maj: r.data?.misesAJour ?? 0 }));
          this.chargerEtat();
        }
      },
      error: (err) => {
        this.enCours.set(false);
        const e = err as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('ADMIN.CATALOGUE.ERR_IMPORT'));
      },
    });
  }

  recommencer() {
    this.nomFichier.set('');
    this.lignes.set([]);
    this.correspondance.set(null);
    this.rapport.set(null);
    this.csvVerifie.set(null);
  }
}
