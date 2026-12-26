// features/patient/documents — mes documents medicaux (A3) : comptes rendus
// de sortie, certificats, arrets de travail signes par un medecin ou une
// sage-femme. Le patient les lit et les imprime ; les documents annules
// n'apparaissent pas.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import type { DocumentMedicalView } from '@baobaoheath/shared-types';
import { DocumentsMedicauxService } from '../../../core/services/documents-medicaux.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-patient-documents',
  standalone: true,
  imports: [DatePipe, MatButtonModule, TranslatePipe],
  templateUrl: './documents.component.html',
  styleUrl: './documents.component.scss',
})
export class DocumentsComponent implements OnInit {
  private readonly service = inject(DocumentsMedicauxService);

  readonly documents = signal<DocumentMedicalView[]>([]);
  readonly chargement = signal(true);
  readonly erreur = signal(false);

  ngOnInit(): void {
    this.service.mesDocuments().subscribe({
      next: (r) => { this.documents.set(r.data ?? []); this.chargement.set(false); },
      error: () => { this.erreur.set(true); this.chargement.set(false); },
    });
  }

  imprimer(d: DocumentMedicalView): void { this.service.ouvrir(d.id); }
}
