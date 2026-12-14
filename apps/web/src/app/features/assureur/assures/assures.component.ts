// features/assureur/assures/assures.component.ts
//
// Les personnes que la compagnie couvre, et ce qu'elle a pris en charge.
//
// **L'écran dit explicitement ce qu'il ne montre pas.** Un assureur qui ne voit
// aucun détail de délivrance pourrait croire à un oubli et le réclamer ; lui
// dire que c'est une règle, et pourquoi, vaut mieux qu'un silence.
import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { AssureView } from '@baobaoheath/shared-types';
import { AssureurService } from '../../../core/services/assureur.service';
import { ColonneExport, ExportListeComponent } from '../../../shared/components/export-liste/export-liste.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { messageDErreur } from '../../../shared/utils/erreur-http';
import { ErreurChargementComponent } from '../../../shared/components/erreur-chargement/erreur-chargement.component';

@Component({
  selector: 'app-assureur-assures',
  standalone: true,
  imports: [CommonModule, FormsModule, MatFormFieldModule, MatInputModule, TranslatePipe, ExportListeComponent, ErreurChargementComponent],
  templateUrl: './assures.component.html',
})
export class AssureurAssuresComponent implements OnInit {
  private service = inject(AssureurService);
  private i18n = inject(I18nService);

  assures = signal<AssureView[]>([]);
  chargement = signal(true);
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  recherche = signal('');

  /**
   * Le filtre se fait ici et non au serveur : une compagnie compte ses assurés
   * par centaines, pas par millions, et une liste déjà chargée se filtre sans
   * aller-retour.
   */
  readonly visibles = computed(() => {
    const q = this.recherche().trim().toLowerCase();
    if (!q) return this.assures();
    return this.assures().filter((a) =>
      `${a.patient.prenom} ${a.patient.nom} ${a.numeroPolice} ${a.numeroAdherent ?? ''} ${a.souscripteur ?? ''}`
        .toLowerCase().includes(q));
  });

  /** Les colonnes du document imprime **et** du fichier : les memes.
   * C'est ce qui empeche la feuille et le tableur de se contredire. */
  readonly colonnes: ColonneExport<AssureView>[] = [
    { titre: 'EXPORT.COL.ASSURE', valeur: (a) => `${a.patient.prenom} ${a.patient.nom}` },
    { titre: 'EXPORT.COL.POLICE', valeur: (a) => a.numeroPolice },
    { titre: 'EXPORT.COL.ENTREPRISE', valeur: (a) => a.souscripteur ?? '' },
    { titre: 'EXPORT.COL.NUMERO_ADHERENT', valeur: (a) => a.numeroAdherent ?? '' },
    { titre: 'EXPORT.COL.STATUT', valeur: (a) => a.statut },
    { titre: 'EXPORT.COL.TAUX_POURCENT', valeur: (a) => a.tauxBasePourcent, nombre: true },
    { titre: 'EXPORT.COL.CONSOMME_ANNEE_GNF', valeur: (a) => a.consommeAnneeGnf, nombre: true },
    { titre: 'EXPORT.COL.PLAFOND_ANNUEL_GNF', valeur: (a) => a.plafondAnnuelGnf, nombre: true },
    { titre: 'EXPORT.COL.PASSAGES', valeur: (a) => a.nombrePassages, nombre: true },
  ];

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreurChargement.set(null);
    this.service.mesAssures().subscribe({
      next: (r) => {
        this.assures.set(r.data ?? []);
        this.chargement.set(false);
      },
      error: (err) => { this.chargement.set(false); this.erreurChargement.set(messageDErreur(err, this.i18n)); },
    });
  }

  montant(gnf: number): string {
    return new Intl.NumberFormat('fr-FR').format(gnf);
  }

  libelleStatut(s: string): string {
    return this.i18n.t(`ASSUREUR.STATUT_${s}`);
  }
}
