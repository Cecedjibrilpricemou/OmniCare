// Seconde chance (2026-12-31) : la fenetre de l'espace patient.
//
// Le patient absent a une seance payee la voit une seule fois, a sa premiere
// visite apres l'absence. Elle est notee vue cote serveur des qu'elle s'ouvre :
// elle ne revient ni au rechargement, ni sur un autre appareil. Le reste vit
// dans Mes rendez-vous (et dans l'e-mail).
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import type { DemandeRendezVousView, SeanceTeleconsultationView } from '@baobaoheath/shared-types';

import { PatientService } from '../../core/services/patient.service';
import { ConfirmDialogComponent, ConfirmDialogData } from '../components/confirm-dialog/confirm-dialog.component';
import { I18nService } from './i18n.service';

/** La premiere seance dont la seconde chance est ouverte et jamais vue. */
export function seanceAProposer(demandes: DemandeRendezVousView[]): SeanceTeleconsultationView | null {
  for (const d of demandes) {
    const c = d.seance?.secondeChance;
    if (d.seance && c?.ouverte && !c.vueLe) return d.seance;
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class SecondeChanceFenetreService {
  private patient = inject(PatientService);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private i18n = inject(I18nService);
  private verifiee = false;

  /** Une fois par session : ouvre la fenetre s'il y a une seconde chance a proposer. */
  verifier(): void {
    if (this.verifiee) return;
    this.verifiee = true;
    this.patient.mesDemandesRendezVous().subscribe({
      next: (r) => {
        const s = seanceAProposer(r.data ?? []);
        if (s) this.ouvrir(s);
      },
      // Sans reponse, rien : Mes rendez-vous et l'e-mail le disent aussi.
      error: () => undefined,
    });
  }

  private ouvrir(s: SeanceTeleconsultationView) {
    this.patient.secondeChanceVue(s.idRendezVous).subscribe({ error: () => undefined });
    const quand = new Date(s.secondeChance!.jusquA).toLocaleString(this.i18n.lang() === 'en' ? 'en-GB' : 'fr-FR', {
      dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC',
    });
    const data: ConfirmDialogData = {
      titre: this.i18n.t('PATIENT.RDV.SECONDE.FENETRE_TITRE'),
      texte: this.i18n.t('PATIENT.RDV.SECONDE.FENETRE_TEXTE', { quand }),
      confirmer: this.i18n.t('PATIENT.RDV.SECONDE.FENETRE_CHOISIR'),
      annuler: this.i18n.t('PATIENT.RDV.SECONDE.FENETRE_PLUS_TARD'),
      icone: 'pi-replay',
    };
    this.dialog.open(ConfirmDialogComponent, { data, width: '440px', autoFocus: false })
      .afterClosed().subscribe((choisir) => {
        if (choisir) void this.router.navigate(['/patient/rendez-vous']);
      });
  }
}
