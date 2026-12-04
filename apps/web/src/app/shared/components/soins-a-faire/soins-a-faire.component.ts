// shared/components/soins-a-faire — ce que l'equipe doit faire maintenant
// (les cliniques, lot 8a, 2026-12-06).
//
// Patient par patient, les soins de l'heure et ceux en retard (en orange). Le
// soignant note « fait » d'un clic, ou « pas fait » avec un motif ; le detail
// et les prises « si besoin » sont dans le plan du patient.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { Router, RouterLink } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import type { HorodatageApi, SoinsAFaireView } from '@baobaoheath/shared-types';

import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { ReleveEquipeComponent } from '../releve/releve-equipe.component';

type Soin = SoinsAFaireView['aFaire'][number];

/** L'heure prevue telle que le serveur l'attend : texte ISO. */
function iso(h: HorodatageApi): string {
  return typeof h === 'string' ? h : h.toISOString();
}

@Component({
  selector: 'app-soins-a-faire',
  standalone: true,
  imports: [DatePipe, FormsModule, MatButtonModule, ReleveEquipeComponent, RouterLink, TranslatePipe],
  templateUrl: './soins-a-faire.component.html',
  styleUrl: './soins-a-faire.component.scss',
})
export class SoinsAFaireComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly hospi = inject(HospitalisationService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly patients = signal<SoinsAFaireView[]>([]);
  readonly chargement = signal(true);
  readonly enCours = signal(false);
  /** Le soin « pas fait » en cours de saisie. */
  readonly nonFait = signal<{ idLigne: string; prevueLe: HorodatageApi } | null>(null);
  readonly motif = signal('');

  /** Le plan d'un patient, dans l'espace ouvert (`.../soins` -> `.../hospitalisations/:id/plan`). */
  lienPlan(idSejour: string): string {
    return `${this.router.url.split('?')[0].replace(/\/soins$/, '')}/hospitalisations/${idSejour}/plan`;
  }

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.hospi.soinsAFaire().subscribe({
      next: (r) => { this.patients.set(r.data ?? []); this.chargement.set(false); },
      error: (e) => { this.chargement.set(false); this.erreur(e); },
    });
  }

  libelleVoie(v: string | null): string {
    return v ? this.i18n.t(`PLAN_SOINS.VOIE_${v}`) : '';
  }

  enSaisie(s: Soin): boolean {
    const n = this.nonFait();
    return !!n && n.idLigne === s.idLigne && n.prevueLe === s.prevueLe;
  }

  fait(s: Soin): void {
    if (this.enCours()) return;
    this.noter(s, { prevueLe: iso(s.prevueLe), statut: 'FAIT' });
  }

  pasFait(s: Soin): void {
    const motif = this.motif().trim();
    if (!this.enSaisie(s) || motif.length < 3 || this.enCours()) return;
    this.noter(s, { prevueLe: iso(s.prevueLe), statut: 'NON_FAIT', motif });
  }

  private noter(s: Soin, dto: { prevueLe: string; statut: 'FAIT' | 'NON_FAIT'; motif?: string }): void {
    this.enCours.set(true);
    this.hospi.administrer(s.idLigne, dto).subscribe({
      next: () => {
        this.enCours.set(false);
        this.nonFait.set(null);
        this.motif.set('');
        // Le soin quitte la liste ; un patient sans rien a faire aussi.
        this.patients.update((l) => l
          .map((p) => ({ ...p, aFaire: p.aFaire.filter((x) => !(x.idLigne === s.idLigne && x.prevueLe === s.prevueLe)) }))
          .filter((p) => p.aFaire.length > 0 || p.siBesoin > 0));
        this.toastr.success(this.i18n.t('PLAN_SOINS.NOTE'));
      },
      error: (e) => { this.enCours.set(false); this.erreur(e); },
    });
  }

  private erreur(e: unknown): void {
    const r = e as { error?: { error?: string } };
    this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
