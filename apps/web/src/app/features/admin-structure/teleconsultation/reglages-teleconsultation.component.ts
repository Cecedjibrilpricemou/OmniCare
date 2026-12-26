// features/admin-structure/teleconsultation — la consultation en ligne de
// la clinique (lot T2, 2026-12-11), sur sa propre page depuis le lot T7.
//
// **Le responsable seul** l'ouvre (un interrupteur, en haut), coche les
// consultations que ses patients peuvent choisir en ligne (lot T7,
// 2026-12-14 : au prix de ses tarifs, le meme qu'au cabinet), et regle la
// duree d'une seance (10 a 60 minutes). Chaque changement va au journal
// d'audit. Le patient ne voit « En ligne » que si l'administration l'a
// ouverte pour le pays ET que la clinique la propose.
//
// Lot T6 : la regle d'annulation (delai sans frais, part rendue apres ce
// delai ou en cas d'absence), montree au patient avant de payer et figee sur
// chaque seance a l'acceptation.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import {
  DELAI_ANNULATION_DEFAUT_HEURES, DELAI_ANNULATION_MAX_HEURES, REMBOURSEMENT_TARDIF_DEFAUT_POURCENT,
  DUREE_SEANCE_DEFAUT, DUREE_SEANCE_MAX, DUREE_SEANCE_MIN,
  type ApiResponse, type ReglesTeleconsultationDto, type ReglesTeleconsultationView,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { messageDErreur } from '../../../shared/utils/erreur-http';
import { ErreurChargementComponent } from '../../../shared/components/erreur-chargement/erreur-chargement.component';

function entierEntre(v: number | null, min: number, max: number): boolean {
  return v !== null && Number.isInteger(v) && v >= min && v <= max;
}

@Component({
  selector: 'app-reglages-teleconsultation',
  standalone: true,
  imports: [DecimalPipe, FormsModule, MatButtonModule, RouterLink, TranslatePipe, ErreurChargementComponent],
  templateUrl: './reglages-teleconsultation.component.html',
  styleUrl: './reglages-teleconsultation.component.scss',
})
export class ReglagesTeleconsultationComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly dureeMin = DUREE_SEANCE_MIN;
  readonly dureeMax = DUREE_SEANCE_MAX;
  readonly delaiMax = DELAI_ANNULATION_MAX_HEURES;

  readonly chargement = signal(true);
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  readonly enCours = signal(false);
  readonly ouverteNationalement = signal(false);
  readonly actes = signal<ReglesTeleconsultationView['actes']>([]);
  readonly proposee = signal(false);
  /** Lot T7 : les consultations cochees, que le patient pourra choisir. */
  readonly cochees = signal<ReadonlySet<string>>(new Set());
  readonly duree = signal<number | null>(DUREE_SEANCE_DEFAUT);
  readonly delai = signal<number | null>(DELAI_ANNULATION_DEFAUT_HEURES);
  readonly pourcent = signal<number | null>(REMBOURSEMENT_TARDIF_DEFAUT_POURCENT);

  readonly dureeValide = computed(() => {
    const d = this.duree();
    return d !== null && Number.isInteger(d) && d >= DUREE_SEANCE_MIN && d <= DUREE_SEANCE_MAX;
  });
  readonly delaiValide = computed(() => entierEntre(this.delai(), 0, DELAI_ANNULATION_MAX_HEURES));
  readonly pourcentValide = computed(() => entierEntre(this.pourcent(), 0, 100));
  /** Proposer sans consultation cochée laisserait le patient sans rien à choisir. */
  readonly sansConsultation = computed(() => this.proposee() && this.cochees().size === 0);
  readonly valide = computed(() =>
    this.dureeValide() && this.delaiValide() && this.pourcentValide() && !this.sansConsultation());

  // 2026-12-26 : le prix se change ici aussi, sans passer par la page Tarifs.
  // C'est le meme acte : le nouveau prix vaut au cabinet comme en ligne.
  readonly prixEnEdition = signal<string | null>(null);
  readonly prixSaisi = signal<number | null>(null);

  editerPrix(a: { id: string; prixGnf: number }): void {
    this.prixEnEdition.set(a.id);
    this.prixSaisi.set(a.prixGnf);
  }

  annulerPrix(): void {
    this.prixEnEdition.set(null);
  }

  prixPret(a: { prixGnf: number }): boolean {
    const p = this.prixSaisi();
    return p !== null && Number.isInteger(p) && p > 0 && p !== a.prixGnf;
  }

  enregistrerPrix(a: { id: string; prixGnf: number }): void {
    if (!this.prixPret(a) || this.enCours()) return;
    const prixGnf = this.prixSaisi()!;
    this.enCours.set(true);
    this.api.patch<ApiResponse<{ id: string; prixGnf: number }>>(`/admin-structure/tarifs/${a.id}`, { prixGnf }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        const nouveau = r.data?.prixGnf ?? prixGnf;
        this.actes.update((l) => l.map((x) => (x.id === a.id ? { ...x, prixGnf: nouveau } : x)));
        this.prixEnEdition.set(null);
        this.toastr.success(this.i18n.t('ADMIN_STRUCTURE.TARIFS.PRIX_OK'));
      },
      error: (err) => {
        this.enCours.set(false);
        this.toastr.error(messageDErreur(err, this.i18n), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }

  estCochee(id: string): boolean {
    return this.cochees().has(id);
  }

  basculer(id: string, coche: boolean): void {
    const suivant = new Set(this.cochees());
    if (coche) suivant.add(id); else suivant.delete(id);
    this.cochees.set(suivant);
  }

  ngOnInit(): void {
    this.charger();
  }

  /** Sans les regles en place, le formulaire montrerait des valeurs par defaut qu'un clic enregistrerait. */
  charger(): void {
    this.chargement.set(true);
    this.erreurChargement.set(null);
    this.api.get<ApiResponse<ReglesTeleconsultationView>>('/admin-structure/teleconsultation').subscribe({
      next: (r) => { if (r.data) this.appliquer(r.data); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreurChargement.set(messageDErreur(err, this.i18n)); },
    });
  }

  private appliquer(r: ReglesTeleconsultationView): void {
    this.ouverteNationalement.set(r.ouverteNationalement);
    this.actes.set(r.actes);
    this.proposee.set(r.proposee);
    this.cochees.set(new Set(r.actes.filter((a) => a.proposeEnLigne).map((a) => a.id)));
    this.duree.set(r.dureeMinutes);
    this.delai.set(r.delaiAnnulationHeures);
    this.pourcent.set(r.remboursementTardifPourcent);
  }

  enregistrer(): void {
    if (!this.valide() || this.enCours()) return;
    this.enCours.set(true);
    const dto: ReglesTeleconsultationDto = {
      proposee: this.proposee(),
      // Seules les consultations encore actives : une cochee puis desactivee ne repart pas.
      idsActesEnLigne: this.actes().filter((a) => this.cochees().has(a.id)).map((a) => a.id),
      dureeMinutes: this.duree()!,
      delaiAnnulationHeures: this.delai()!, remboursementTardifPourcent: this.pourcent()!,
    };
    this.api.put<ApiResponse<ReglesTeleconsultationView>>('/admin-structure/teleconsultation', dto).subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.appliquer(r.data);
        this.toastr.success(this.i18n.t('ADMIN_STRUCTURE.TELE.OK'), this.i18n.t('COMMON.SUCCESS'));
      },
      error: (err) => {
        this.enCours.set(false);
        const e = err as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }
}
