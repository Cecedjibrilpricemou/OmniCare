// features/medecin/barre-seance — lot T4 (2026-12-12) : la barre de la seance
// en ligne, en haut de la fiche de consultation du medecin.
//
//   - « Appeler en video » ou « en audio seul » : l'appel part vers le patient
//     de la seance, et lui seul ; on peut relancer jusqu'a la fin prevue + 10 min ;
//   - « Terminer la seance » : le medecin seul ; le patient voit un resume sans
//     contenu medical ;
//   - « Interrompre » : la video est necessaire, ou l'appel a coupe et ne
//     reprend pas. L'accueil reprogramme, sans nouvelle facture.
//
// La fenetre d'appel elle-meme est celle de toute l'application ; chez le
// medecin, elle se range a cote de la fiche. Rien n'est enregistre.
import { Component, DestroyRef, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import { limiteRelance } from '@baobaoheath/shared-types';
import type { SeanceDeLaFicheView } from '@baobaoheath/shared-types';

import { MedecinService } from '../../../core/services/medecin.service';
import { SocketService } from '../../../core/services/socket.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { AppelService } from '../../../shared/services/appel.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { suivreRendezVousEnDirect } from '../../../shared/utils/rendez-vous-en-direct';

type Confirmation = 'terminer' | 'VIDEO_REQUISE' | 'COUPURE' | null;

@Component({
  selector: 'app-barre-seance',
  standalone: true,
  imports: [DatePipe, MatButtonModule, TranslatePipe],
  templateUrl: './barre-seance.component.html',
  styleUrl: './barre-seance.component.scss',
})
export class BarreSeanceComponent implements OnInit {
  readonly seance = input.required<SeanceDeLaFicheView>();
  readonly patient = input.required<{ prenom: string; nom: string; photoUrl: string | null }>();
  /** La seance a change (terminee, interrompue, commencee) : la fiche se recharge. */
  readonly change = output<void>();

  private medecin = inject(MedecinService);
  private appels = inject(AppelService);
  private socket = inject(SocketService);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  readonly maintenant = signal(Date.now());
  readonly enCours = signal(false);
  readonly confirmation = signal<Confirmation>(null);

  /** Un appel de cette seance est en cours (ou sonne). */
  readonly appelEnCours = computed(() => this.appels.appel()?.idRendezVous === this.seance().id);
  readonly limite = computed(() => limiteRelance(new Date(this.seance().prevuLe), this.seance().dureeMinutes ?? 0));
  readonly ouverte = computed(() => ['PRESENT', 'EN_CONSULTATION'].includes(this.seance().statut));
  /** On peut (re)lancer l'appel : seance ouverte, avant la fin prevue + 10 min, pas d'autre appel. */
  readonly peutAppeler = computed(() =>
    this.ouverte() && this.maintenant() <= this.limite().getTime() && !this.appels.appel());
  readonly dureeMinutes = computed(() => {
    const s = this.seance();
    if (!s.seanceDebutLe || !s.seanceFinLe) return null;
    return Math.max(1, Math.round((new Date(s.seanceFinLe).getTime() - new Date(s.seanceDebutLe).getTime()) / 60_000));
  });

  ngOnInit(): void {
    const minuterie = setInterval(() => this.maintenant.set(Date.now()), 15_000);
    this.destroyRef.onDestroy(() => clearInterval(minuterie));
    // Le patient decroche, l'accueil reprogramme : la fiche suit en direct.
    suivreRendezVousEnDirect(this.socket, this.destroyRef, () => this.change.emit());
    // Arrive par « Commencer » : l'appel part tout de suite, en video.
    if (this.route.snapshot.queryParamMap.get('appeler') && this.peutAppeler()) void this.appeler(true);
  }

  async appeler(video: boolean): Promise<void> {
    if (!this.peutAppeler()) return;
    const p = this.patient();
    await this.appels.appelerSeance(this.seance().id, { prenom: p.prenom, nom: p.nom, photoUrl: p.photoUrl }, video);
  }

  confirmer(c: Confirmation): void {
    this.confirmation.set(this.confirmation() === c ? null : c);
  }

  terminer(): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.medecin.terminerSeance(this.seance().id).subscribe({
      next: () => {
        this.enCours.set(false);
        this.confirmation.set(null);
        this.appels.raccrocher();
        this.toastr.success(this.i18n.t('TELE_SEANCE.OK_TERMINEE'));
        this.change.emit();
      },
      error: (err) => { this.enCours.set(false); this.erreur(err, 'TELE_SEANCE.ERR_TERMINER'); },
    });
  }

  interrompre(raison: 'VIDEO_REQUISE' | 'COUPURE'): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.medecin.interrompreSeance(this.seance().id, { raison }).subscribe({
      next: () => {
        this.enCours.set(false);
        this.confirmation.set(null);
        this.appels.raccrocher();
        this.toastr.info(this.i18n.t('TELE_SEANCE.OK_INTERROMPUE'));
        this.change.emit();
      },
      error: (err) => { this.enCours.set(false); this.erreur(err, 'TELE_SEANCE.ERR_INTERROMPRE'); },
    });
  }

  private erreur(err: unknown, cle: string): void {
    const e = err as { status?: number; error?: { error?: string } };
    this.toastr.error(
      e?.status === 0 ? this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE') : e?.error?.error ?? this.i18n.t(cle),
      this.i18n.t('COMMON.ERROR_TITLE'),
    );
  }
}
