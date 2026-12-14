// features/hopital/facture-visite — la facture de la visite (l'argent des
// cliniques, lot 2, 2026-12-02).
//
// Elle se remplit d'elle-meme : la consultation choisie a l'admission, les
// examens faits au laboratoire de l'etablissement. L'accueil y ajoute les
// autres actes (soins, pansements...) et annule une ligne avec un motif.
// **Chaque ligne garde le nom et le prix du moment.** Seuls l'accueil et
// l'administrateur voient ce bloc : le medecin ne voit aucun montant.
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { ActeFacturableView, FactureVisiteView, LigneFactureVisiteView } from '@baobaoheath/shared-types';

import { HopitalService } from '../../../core/services/hopital.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { messageDErreur } from '../../../shared/utils/erreur-http';
import { ErreurChargementComponent } from '../../../shared/components/erreur-chargement/erreur-chargement.component';

@Component({
  selector: 'app-facture-visite',
  standalone: true,
  imports: [DecimalPipe, FormsModule, MatButtonModule, TranslatePipe, ErreurChargementComponent],
  templateUrl: './facture-visite.component.html',
  styleUrl: './facture-visite.component.scss',
})
export class FactureVisiteComponent implements OnInit {
  private readonly hopital = inject(HopitalService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly idEpisode = input.required<string>();
  /** Faux pour une visite annulee : on lit, on ne touche plus. */
  readonly modifiable = input(true);

  readonly facture = signal<FactureVisiteView | null>(null);
  readonly actes = signal<ActeFacturableView[]>([]);
  readonly chargement = signal(true);
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  readonly enCours = signal(false);

  readonly idActe = signal('');
  readonly quantite = signal<number | null>(1);
  readonly aAnnuler = signal<LigneFactureVisiteView | null>(null);
  readonly motif = signal('');

  readonly ouverte = computed(() => this.modifiable() && (this.facture()?.statut ?? 'OUVERTE') === 'OUVERTE');
  readonly peutAjouter = computed(() => {
    const q = this.quantite();
    return !this.enCours() && !!this.idActe() && q !== null && Number.isInteger(q) && q >= 1 && q <= 100;
  });
  /** Un examen sans prix declare au plateau entre a 0 : on le signale. */
  readonly sansPrix = computed(() => (this.facture()?.lignes ?? []).some((l) => !l.annulee && l.prixUnitaireGnf === 0));

  ngOnInit(): void {
    this.hopital.actesFacturables().subscribe({ next: (r) => this.actes.set(r.data ?? []), error: () => this.actes.set([]) });
    this.charger();
  }

  charger(): void {
    this.erreurChargement.set(null);
    this.hopital.factureVisite(this.idEpisode()).subscribe({
      next: (r) => { this.facture.set(r.data ?? null); this.chargement.set(false); },
      error: (err) => { this.chargement.set(false); this.erreurChargement.set(messageDErreur(err, this.i18n)); },
    });
  }

  libelleActe(a: ActeFacturableView): string {
    return `${a.libelle} — ${new Intl.NumberFormat('fr-FR').format(a.prixGnf)} GNF`;
  }

  ajouter(): void {
    if (!this.peutAjouter()) return;
    this.enCours.set(true);
    this.hopital.ajouterActeFacture(this.idEpisode(), { idActe: this.idActe(), quantite: this.quantite()! }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.facture.set(r.data ?? null);
        this.idActe.set('');
        this.quantite.set(1);
        this.toastr.success(this.i18n.t('HOPITAL.FACTURE.AJOUT_OK'));
      },
      error: (e) => this.erreur(e),
    });
  }

  demanderAnnulation(l: LigneFactureVisiteView): void {
    this.motif.set('');
    this.aAnnuler.set(l);
  }

  confirmerAnnulation(): void {
    const l = this.aAnnuler();
    if (!l || this.motif().trim().length < 3 || this.enCours()) return;
    this.enCours.set(true);
    this.hopital.annulerLigneFacture(l.id, this.motif().trim()).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.facture.set(r.data ?? null);
        this.aAnnuler.set(null);
        this.toastr.success(this.i18n.t('HOPITAL.FACTURE.ANNULATION_OK'));
      },
      error: (e) => this.erreur(e),
    });
  }

  private erreur(e: unknown): void {
    this.enCours.set(false);
    const r = e as { error?: { error?: string } };
    this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
