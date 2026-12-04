// shared/components/releve — les heures des equipes, pour l'administrateur
// (les cliniques, lot 8b, 2026-12-04).
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';

import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-equipes-soins',
  standalone: true,
  imports: [FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './equipes-soins.component.html',
  styleUrl: './releve.scss',
})
export class EquipesSoinsComponent implements OnInit {
  private readonly hospi = inject(HospitalisationService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly debutJour = signal<number | null>(7);
  readonly debutNuit = signal<number | null>(19);
  readonly enCours = signal(false);

  ngOnInit(): void {
    this.hospi.equipes().subscribe({
      next: (r) => { if (r.data) { this.debutJour.set(r.data.debutJour); this.debutNuit.set(r.data.debutNuit); } },
      error: () => undefined,
    });
  }

  valide(): boolean {
    const j = this.debutJour(), n = this.debutNuit();
    return j !== null && n !== null && Number.isInteger(j) && Number.isInteger(n) && j >= 0 && n <= 23 && j < n;
  }

  enregistrer(): void {
    if (!this.valide() || this.enCours()) return;
    this.enCours.set(true);
    this.hospi.enregistrerEquipes({ debutJour: this.debutJour()!, debutNuit: this.debutNuit()! }).subscribe({
      next: () => { this.enCours.set(false); this.toastr.success(this.i18n.t('RELEVE.HEURES_ENREGISTREES')); },
      error: (e) => {
        this.enCours.set(false);
        const er = e as { error?: { error?: string } };
        this.toastr.error(er?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }
}
