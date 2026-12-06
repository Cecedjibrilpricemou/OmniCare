// 2026-12-06 : le patient complete une fois sa date de naissance et son sexe.
//
// L'inscription en ligne les inventait (01/01/2000, M). Ce n'etait pas une
// declaration du patient : il les donne lui-meme, une seule fois, et le
// serveur garde la trace de chaque valeur changee. Ensuite, la seule porte
// est la demande de correction a l'accueil (R15).
import { Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ToastrService } from 'ngx-toastr';
import { PatientService } from '../../../../core/services/patient.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../../shared/services/i18n.service';

/** Aujourd'hui en AAAA-MM-JJ, heure locale. */
function aujourdhui(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

@Component({
  selector: 'app-completer-identite',
  standalone: true,
  imports: [FormsModule, MatFormFieldModule, MatInputModule, MatSelectModule, TranslatePipe],
  templateUrl: './completer-identite.component.html',
  styleUrl: './completer-identite.component.scss',
})
export class CompleterIdentiteComponent {
  private patientService = inject(PatientService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  /** Previent le profil, qui recharge le dossier. */
  readonly complete = output<void>();

  readonly dateMax = aujourdhui();
  form = { dateNaissance: '', sexe: '' as '' | 'M' | 'F' };
  envoi = signal(false);

  valider() {
    const { dateNaissance, sexe } = this.form;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateNaissance) || dateNaissance > this.dateMax || dateNaissance < '1900-01-01') {
      this.toastr.error(this.i18n.t('PATIENT.COMPLETER_IDENTITE.ERR_DATE')); return;
    }
    if (sexe !== 'M' && sexe !== 'F') {
      this.toastr.error(this.i18n.t('PATIENT.COMPLETER_IDENTITE.ERR_SEXE')); return;
    }
    this.envoi.set(true);
    this.patientService.completerIdentite({ dateNaissance, sexe }).subscribe({
      next: () => {
        this.envoi.set(false);
        this.toastr.success(this.i18n.t('PATIENT.COMPLETER_IDENTITE.SUCCES'));
        this.complete.emit();
      },
      error: (err) => {
        this.envoi.set(false);
        this.toastr.error(err?.error?.error ?? err?.error?.message ?? this.i18n.t('PATIENT.COMPLETER_IDENTITE.ERR_ENVOI'));
      },
    });
  }
}
