// features/admin/export/export.component.ts
import { Component, inject, signal } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AdminService } from '../../../core/services/admin.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

@Component({
  selector: 'app-export',
  standalone: true,
  imports: [
    MatFormFieldModule, MatSelectModule,CommonModule, FormsModule, TranslatePipe],
  templateUrl: './export.component.html',
  styleUrl: './export.component.scss'
})
export class ExportComponent {
  private adminService = inject(AdminService);
  private i18n = inject(I18nService);

  isExporting  = signal(false);
  successMsg   = signal('');
  errorMsg     = signal('');

  // L'export ne porte que des chiffres agreges (decision du 2026-11-22).
  formatOptions = [
    { label: 'JSON', value: 'json' },
    { label: 'CSV',  value: 'csv'  },
    { label: 'DHIS2', value: 'dhis2' }
  ];

  get periodeOptions() {
    return [
      { label: this.i18n.t('ADMIN.EXPORT.PERIODE_7J'), value: '7j' },
      { label: this.i18n.t('ADMIN.EXPORT.PERIODE_30J'), value: '30j' },
      { label: this.i18n.t('ADMIN.EXPORT.PERIODE_3M'), value: '3m' },
      { label: this.i18n.t('ADMIN.EXPORT.PERIODE_ALL'), value: 'all' }
    ];
  }

  formatSelectionne  = 'json';
  periodeSelectionnee = '30j';

  exporter() {
    this.isExporting.set(true);
    this.successMsg.set('');
    this.errorMsg.set('');

    const jour = new Date().toISOString().split('T')[0];
    const erreur = (err: { error?: { error?: string; message?: string } }) => {
      this.isExporting.set(false);
      this.errorMsg.set(err?.error?.error ?? err?.error?.message ?? this.i18n.t('ADMIN.EXPORT.ERR_EXPORT'));
    };

    // Le CSV arrive en texte : il se telecharge tel quel. Il etait lu comme
    // du JSON, et ne fonctionnait pas.
    if (this.formatSelectionne === 'csv') {
      this.adminService.exporterAnalyticsCsv(this.periodeSelectionnee).subscribe({
        next: (r) => this.telecharger(r.body ?? new Blob([]), `export-agrege-${jour}.csv`),
        error: erreur,
      });
      return;
    }

    this.adminService.exportAnalytics(this.formatSelectionne, this.periodeSelectionnee).subscribe({
      next: (response) => {
        const data = (response as { data?: { contenu?: unknown } })?.data;
        // DHIS2 : le jeu de valeurs seul, pret a importer. JSON : les lignes et leur bilan.
        const contenu = this.formatSelectionne === 'dhis2' ? data?.contenu : data;
        const blob = new Blob([JSON.stringify(contenu ?? null, null, 2)], { type: 'application/json' });
        this.telecharger(blob, `export-agrege-${this.formatSelectionne}-${jour}.json`);
      },
      error: erreur,
    });
  }

  private telecharger(blob: Blob, nom: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nom;
    a.click();
    URL.revokeObjectURL(url);
    this.isExporting.set(false);
    this.successMsg.set(this.i18n.t('ADMIN.EXPORT.SUCCESS_EXPORT'));
    setTimeout(() => this.successMsg.set(''), 3000);
  }
}
