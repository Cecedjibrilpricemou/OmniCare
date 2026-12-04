// shared/components/releve — la releve d'un patient, dans son plan de soins
// (les cliniques, lot 8b, 2026-12-04).
//
// En fin de garde, un soignant ecrit la releve ; une par patient et par garde,
// jamais modifiee. Les dernieres releves restent lisibles, avec « pris
// connaissance ».
import { Component, OnInit, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type { RelevesSejourView, ReleveView } from '@baobaoheath/shared-types';

import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

@Component({
  selector: 'app-releve-patient',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './releve-patient.component.html',
  styleUrl: './releve.scss',
})
export class RelevePatientComponent implements OnInit {
  private readonly hospi = inject(HospitalisationService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly idSejour = input.required<string>();
  readonly vue = signal<RelevesSejourView | null>(null);
  readonly texte = signal('');
  readonly enCours = signal(false);

  ngOnInit(): void {
    this.hospi.releves(this.idSejour()).subscribe({
      next: (r) => this.vue.set(r.data ?? null),
      error: () => this.vue.set(null),
    });
  }

  ecrire(): void {
    const texte = this.texte().trim();
    if (texte.length < 3 || this.enCours()) return;
    this.enCours.set(true);
    this.hospi.ecrireReleve(this.idSejour(), { texte }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.vue.set(r.data ?? null);
        this.texte.set('');
        this.toastr.success(this.i18n.t('RELEVE.ENREGISTREE'));
      },
      error: (e) => { this.enCours.set(false); this.erreur(e); },
    });
  }

  lu(r: ReleveView): void {
    if (r.luParMoi || this.enCours()) return;
    this.enCours.set(true);
    this.hospi.prendreConnaissance(r.id).subscribe({
      next: () => {
        this.enCours.set(false);
        this.vue.update((v) => v && ({ ...v, releves: v.releves.map((x) => (x.id === r.id ? { ...x, luParMoi: true, lectures: x.lectures + 1 } : x)) }));
      },
      error: (e) => { this.enCours.set(false); this.erreur(e); },
    });
  }

  private erreur(e: unknown): void {
    const r = e as { error?: { error?: string } };
    this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
