// shared/components/releve — ce que l'equipe qui arrive doit lire (les
// cliniques, lot 8b, 2026-12-04).
//
// Patient par patient : la releve de la garde precedente, et les soins pas
// faits ou jamais notes. Chaque soignant clique « pris connaissance ».
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { ReleveEquipeView } from '@baobaoheath/shared-types';

import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-releve-equipe',
  standalone: true,
  imports: [DatePipe, MatButtonModule, TranslatePipe],
  templateUrl: './releve-equipe.component.html',
  styleUrl: './releve.scss',
})
export class ReleveEquipeComponent implements OnInit {
  private readonly hospi = inject(HospitalisationService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly patients = signal<ReleveEquipeView[]>([]);
  readonly enCours = signal(false);
  readonly ouvert = signal(true);

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.hospi.releveEquipe().subscribe({
      next: (r) => this.patients.set((r.data ?? []).filter((p) => p.releve || p.nonFaits.length)),
      error: () => this.patients.set([]),
    });
  }

  aLire(p: ReleveEquipeView): boolean {
    return !!p.releve && !p.releve.luParMoi;
  }

  lu(p: ReleveEquipeView): void {
    const r = p.releve;
    if (!r || r.luParMoi || this.enCours()) return;
    this.enCours.set(true);
    this.hospi.prendreConnaissance(r.id).subscribe({
      next: () => {
        this.enCours.set(false);
        this.patients.update((l) => l.map((x) => (x.idSejour === p.idSejour && x.releve ? { ...x, releve: { ...x.releve, luParMoi: true, lectures: x.releve.lectures + 1 } } : x)));
      },
      error: (e) => {
        this.enCours.set(false);
        const er = e as { error?: { error?: string } };
        this.toastr.error(er?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
