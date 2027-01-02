// Seconde chance (2026-12-31) : le patient absent a une seance payee peut la
// refaire une fois, sans payer. Il donne 1 a 3 disponibilites (un jour et un
// moment, jamais de texte libre) ; l'accueil fixe l'heure.
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import {
  HORIZON_CRENEAUX_SECONDE_CHANCE_JOURS, MAX_CRENEAUX_SECONDE_CHANCE, MOMENTS_CRENEAU,
  type CreneauSecondeChance, type MomentCreneau, type SeanceTeleconsultationView,
} from '@baobaoheath/shared-types';

import { PatientService } from '../../../../core/services/patient.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../../shared/services/i18n.service';

/** Le jour AAAA-MM-JJ d'un instant (Conakry vit a l'heure UTC). */
function jourDe(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Des creneaux qu'on peut envoyer : 1 a 3, un jour dans la periode, sans doublon. */
export function creneauxPrets(lignes: CreneauSecondeChance[], min: string, max: string): boolean {
  if (lignes.length < 1 || lignes.length > MAX_CRENEAUX_SECONDE_CHANCE) return false;
  if (lignes.some((l) => !l.date || l.date < min || l.date > max)) return false;
  return new Set(lignes.map((l) => `${l.date}|${l.moment}`)).size === lignes.length;
}

function aDesDoublons(lignes: CreneauSecondeChance[]): boolean {
  const remplies = lignes.filter((l) => l.date);
  return new Set(remplies.map((l) => `${l.date}|${l.moment}`)).size !== remplies.length;
}

@Component({
  selector: 'app-seconde-chance',
  standalone: true,
  imports: [DatePipe, MatButtonModule, TranslatePipe],
  templateUrl: './seconde-chance.component.html',
  styleUrl: './seconde-chance.component.scss',
})
export class SecondeChanceComponent {
  private patient = inject(PatientService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  readonly seance = input.required<SeanceTeleconsultationView>();
  readonly maintenant = input<number>(Date.now());
  /** Les disponibilites sont parties : la page recharge. */
  readonly envoye = output<void>();

  readonly moments = MOMENTS_CRENEAU;
  readonly max = MAX_CRENEAUX_SECONDE_CHANCE;
  readonly lignes = signal<CreneauSecondeChance[]>([{ date: '', moment: 'MATIN' }]);
  readonly envoi = signal(false);

  readonly chance = computed(() => this.seance().secondeChance);
  readonly jourMin = computed(() => jourDe(this.maintenant()));
  readonly jourMax = computed(() => jourDe(this.maintenant() + HORIZON_CRENEAUX_SECONDE_CHANCE_JOURS * 86_400_000));
  readonly pret = computed(() => creneauxPrets(this.lignes(), this.jourMin(), this.jourMax()));
  readonly doublon = computed(() => aDesDoublons(this.lignes()));

  ajouter() {
    if (this.lignes().length >= this.max) return;
    this.lignes.update((l) => [...l, { date: '', moment: 'MATIN' }]);
  }

  retirer(i: number) {
    if (this.lignes().length <= 1) return;
    this.lignes.update((l) => l.filter((_, j) => j !== i));
  }

  changerJour(i: number, date: string) {
    this.lignes.update((l) => l.map((c, j) => (j === i ? { ...c, date } : c)));
  }

  changerMoment(i: number, moment: MomentCreneau) {
    this.lignes.update((l) => l.map((c, j) => (j === i ? { ...c, moment } : c)));
  }

  /** « 23 décembre 2026 », pour la liste des creneaux envoyes. */
  jour(date: string): Date {
    return new Date(`${date}T12:00:00Z`);
  }

  envoyer() {
    if (this.envoi() || !this.pret()) return;
    this.envoi.set(true);
    const creneaux = this.lignes().map((l) => ({ date: l.date, moment: l.moment }));
    this.patient.envoyerSecondeChance(this.seance().idRendezVous, { creneaux }).subscribe({
      next: () => {
        this.envoi.set(false);
        this.toastr.success(this.i18n.t('PATIENT.RDV.SECONDE.OK'), this.i18n.t('COMMON.SUCCESS'));
        this.envoye.emit();
      },
      error: (err: { error?: { message?: string } }) => {
        this.envoi.set(false);
        this.toastr.error(err?.error?.message || this.i18n.t('PATIENT.RDV.SECONDE.ERR'), this.i18n.t('COMMON.ERROR_TITLE'));
        this.envoye.emit();
      },
    });
  }
}
