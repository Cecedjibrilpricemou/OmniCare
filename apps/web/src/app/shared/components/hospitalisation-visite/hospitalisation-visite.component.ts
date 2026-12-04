// shared/components/hospitalisation-visite — l'hospitalisation, vue depuis la
// visite du patient, par le medecin ou la sage-femme (lot 7a, 2026-12-04).
//
// Le praticien decide d'hospitaliser (un service souhaite, une consigne pour
// l'accueil - jamais un diagnostic), retire sa decision tant que le patient
// n'est pas installe, puis decide la sortie.
import { Component, OnInit, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import { MODES_SORTIE, type ApiResponse, type ModeSortie, type SejourView, type ServiceHospitalierView } from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-hospitalisation-visite',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './hospitalisation-visite.component.html',
  styleUrl: './hospitalisation-visite.component.scss',
})
export class HospitalisationVisiteComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly hospi = inject(HospitalisationService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly idEpisode = input.required<string>();
  /** La visite est close : on ne decide plus d'hospitaliser. */
  readonly visiteTerminee = input(false);

  readonly modes = MODES_SORTIE;
  readonly sejour = signal<SejourView | null>(null);
  readonly charge = signal(false);
  readonly enCours = signal(false);
  readonly formulaire = signal(false);
  readonly services = signal<ServiceHospitalierView[]>([]);
  readonly idService = signal('');
  readonly consigne = signal('');
  readonly sortieOuverte = signal(false);
  readonly modeSortie = signal<ModeSortie>('NORMALE');

  ngOnInit(): void {
    this.hospi.deLaVisite(this.idEpisode()).subscribe({
      next: (r) => { this.sejour.set(r.data ?? null); this.charge.set(true); },
      error: () => this.charge.set(true),
    });
  }

  ouvrir(): void {
    this.formulaire.set(true);
    // Les services ouverts de l'etablissement, s'il en a.
    this.api.get<ApiResponse<ServiceHospitalierView[]>>('/hopital/services').subscribe({
      next: (r) => this.services.set((r.data ?? []).filter((s) => s.actif)),
      error: () => this.services.set([]),
    });
  }

  libelleMode(m: string): string {
    return this.i18n.t(`HOSPI.MODE_${m}`);
  }

  hospitaliser(): void {
    this.envoyer(this.hospi.hospitaliser(this.idEpisode(), { idServiceSouhaite: this.idService() || null, consigne: this.consigne().trim() || null }), 'HOSPI.DECIDEE');
  }

  annuler(): void {
    const s = this.sejour();
    if (s) this.envoyer(this.hospi.annuler(s.id), 'HOSPI.ANNULEE');
  }

  sortir(): void {
    const s = this.sejour();
    if (s) this.envoyer(this.hospi.sortie(s.id, { modeSortie: this.modeSortie() }), 'HOSPI.SORTIE_FAITE');
  }

  private envoyer(requete: ReturnType<HospitalisationService['annuler']>, message: string): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    requete.subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.sejour.set(r.data ?? null);
        this.formulaire.set(false);
        this.sortieOuverte.set(false);
        this.toastr.success(this.i18n.t(message));
      },
      error: (e) => {
        this.enCours.set(false);
        const r = e as { error?: { error?: string } };
        this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
