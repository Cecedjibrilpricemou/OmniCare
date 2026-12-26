// features/patient/grossesse — ma grossesse (A4) : le terme prevu, les visites
// prenatales et la prochaine date, puis l'accouchement.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import type { GrossesseView } from '@baobaoheath/shared-types';
import { MaterniteService } from '../../../core/services/maternite.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-patient-grossesse',
  standalone: true,
  imports: [DatePipe, TranslatePipe],
  templateUrl: './grossesse.component.html',
  styleUrl: '../../medecin/maternite/maternite.component.scss',
})
export class GrossesseComponent implements OnInit {
  private readonly service = inject(MaterniteService);
  readonly grossesses = signal<GrossesseView[]>([]);
  readonly chargement = signal(true);

  ngOnInit(): void {
    this.service.mesGrossesses().subscribe({
      next: (r) => { this.grossesses.set(r.data ?? []); this.chargement.set(false); },
      error: () => this.chargement.set(false),
    });
  }
}
