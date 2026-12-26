// features/medecin/maternite — les grossesses suivies dans l'etablissement (A4).
// La liste des dossiers en cours (alertes d'abord), et l'ouverture d'un dossier
// pour une patiente deja venue ici.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import type { GrossesseResumeView, PatientRechercheView } from '@baobaoheath/shared-types';
import { HopitalService } from '../../../core/services/hopital.service';
import { MaterniteService } from '../../../core/services/maternite.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

/** Le terme prevu : dernieres regles + 280 jours (AAAA-MM-JJ). */
export function termeDepuisDdr(ddr: string): string | null {
  const t = Date.parse(`${ddr}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return new Date(t + 280 * 86_400_000).toISOString().slice(0, 10);
}

@Component({
  selector: 'app-maternite',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, RouterLink, TranslatePipe],
  templateUrl: './maternite.component.html',
  styleUrl: './maternite.component.scss',
})
export class MaterniteComponent implements OnInit {
  private readonly service = inject(MaterniteService);
  private readonly hopital = inject(HopitalService);
  private readonly router = inject(Router);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly grossesses = signal<GrossesseResumeView[]>([]);
  readonly chargement = signal(true);
  readonly enCours = signal(false);

  readonly formulaire = signal(false);
  readonly recherche = signal('');
  readonly resultats = signal<PatientRechercheView[]>([]);
  readonly patiente = signal<PatientRechercheView | null>(null);
  readonly ddr = signal('');
  readonly gestite = signal<number | null>(1);
  readonly parite = signal<number | null>(0);
  readonly facteursRisque = signal('');
  readonly aRisque = signal(false);

  readonly terme = termeDepuisDdr;

  ngOnInit(): void {
    this.service.grossesses().subscribe({
      next: (r) => { this.grossesses.set(r.data ?? []); this.chargement.set(false); },
      error: () => this.chargement.set(false),
    });
  }

  chercher(): void {
    const q = this.recherche().trim();
    if (q.length < 2) return;
    this.hopital.rechercherPatients(q).subscribe({
      next: (r) => this.resultats.set((r.data ?? []).filter((p) => p.sexe === 'F')),
      error: () => this.resultats.set([]),
    });
  }

  choisir(p: PatientRechercheView): void { this.patiente.set(p); this.resultats.set([]); }

  peutOuvrir(): boolean {
    const g = this.gestite(), p = this.parite();
    return !!this.patiente() && !!termeDepuisDdr(this.ddr()) && g !== null && p !== null && g >= 1 && p >= 0 && p < g;
  }

  ouvrir(): void {
    const p = this.patiente();
    if (!p || !this.peutOuvrir() || this.enCours()) return;
    this.enCours.set(true);
    this.service.ouvrir({
      idPatient: p.id, ddr: this.ddr(), gestite: this.gestite()!, parite: this.parite()!,
      ...(this.facteursRisque().trim() ? { facteursRisque: this.facteursRisque().trim() } : {}), aRisque: this.aRisque(),
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.toastr.success(this.i18n.t('MATERNITE.OUVERT'));
        if (r.data) this.router.navigate(['/medecin/maternite', r.data.id]);
      },
      error: (e) => { this.enCours.set(false); this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR')); },
    });
  }
}
