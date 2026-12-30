// features/patient/paiements/factures-visite — les factures des visites du
// patient, et leur paiement en ligne (l'argent des cliniques, lot 3b,
// 2026-12-03).
//
// Le patient voit les actes, le total, le deja paye et le reste. Il paie le
// reste par Orange Money ou MTN : une demande sur son telephone, qu'il
// confirme avec son code, ou un lien de paiement. L'argent n'est compte qu'une
// fois confirme par l'operateur : il le verifie ici.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import type { ApiResponse, FactureVisitePatientView, ModePaiementMobile, PaiementVisiteLanceView } from '@baobaoheath/shared-types';

import { ApiService } from '../../../../core/services/api.service';
import { I18nService } from '../../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../../shared/pipes/translate.pipe';
import { messageDErreur } from '../../../../shared/utils/erreur-http';
import { ErreurChargementComponent } from '../../../../shared/components/erreur-chargement/erreur-chargement.component';

@Component({
  selector: 'app-factures-visite-patient',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, TranslatePipe, ErreurChargementComponent],
  templateUrl: './factures-visite.component.html',
  styleUrl: './factures-visite.component.scss',
})
export class FacturesVisitePatientComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly modes: ModePaiementMobile[] = ['ORANGE_MONEY', 'MTN_MOMO'];
  readonly factures = signal<FactureVisitePatientView[]>([]);
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  readonly aPayer = signal<FactureVisitePatientView | null>(null);
  readonly mode = signal<ModePaiementMobile>('ORANGE_MONEY');
  readonly numero = signal('');
  readonly enCours = signal(false);
  /** La demande partie : le patient confirme sur son telephone, puis verifie. */
  readonly lance = signal<PaiementVisiteLanceView | null>(null);

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.erreurChargement.set(null);
    this.api.get<ApiResponse<FactureVisitePatientView[]>>('/patients/factures-visite').subscribe({
      next: (r) => this.factures.set(r.data ?? []),
      error: (err) => { this.factures.set([]); this.erreurChargement.set(messageDErreur(err, this.i18n)); },
    });
  }

  libelleMode(m: ModePaiementMobile): string {
    return this.i18n.t(`PATIENT.PAIEMENTS.MODE_${m}`);
  }

  ouvrir(f: FactureVisitePatientView): void {
    this.mode.set('ORANGE_MONEY');
    this.numero.set('');
    this.lance.set(null);
    this.aPayer.set(f);
  }

  payer(): void {
    const f = this.aPayer();
    if (!f || this.enCours()) return;
    this.enCours.set(true);
    const numero = this.numero().replace(/\s+/g, '');
    this.api.post<ApiResponse<PaiementVisiteLanceView>>(`/patients/factures-visite/${f.id}/payer`, {
      modePaiement: this.mode(),
      ...(numero ? { numero } : {}),
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        const lance = r.data ?? null;
        // Confirme d'emblee (le mode demo, 2026-12-30) : rien a attendre.
        if (lance?.statut === 'CONFIRME') {
          this.toastr.success(this.i18n.t('PATIENT.FACTURES_VISITE.PAYE_OK'));
          this.aPayer.set(null);
          this.lance.set(null);
          this.charger();
          return;
        }
        this.lance.set(lance);
        // Un lien de paiement : il s'ouvre ; sinon, la demande est sur le telephone.
        if (lance?.urlPaiement) window.open(lance.urlPaiement, '_blank', 'noopener');
      },
      error: (e) => this.erreur(e),
    });
  }

  verifier(idEncaissement: string): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.api.post<ApiResponse<PaiementVisiteLanceView>>(`/patients/paiements-visite/${idEncaissement}/verifier`, {}).subscribe({
      next: (r) => {
        this.enCours.set(false);
        const statut = r.data?.statut;
        if (statut === 'CONFIRME') {
          this.toastr.success(this.i18n.t('PATIENT.FACTURES_VISITE.PAYE_OK'));
          this.aPayer.set(null);
          this.lance.set(null);
        } else if (statut === 'ECHOUE') {
          this.toastr.error(this.i18n.t('PATIENT.FACTURES_VISITE.ECHEC'));
          this.lance.set(null);
        } else {
          this.toastr.info(this.i18n.t('PATIENT.FACTURES_VISITE.ENCORE_EN_ATTENTE'));
        }
        this.charger();
      },
      error: (e) => this.erreur(e),
    });
  }

  private erreur(e: unknown): void {
    this.enCours.set(false);
    const r = e as { error?: { error?: string } };
    this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
