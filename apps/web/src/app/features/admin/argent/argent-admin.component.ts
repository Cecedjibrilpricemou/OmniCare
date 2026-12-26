// R1 / R2 (2026-12-26) : la commission et les releves, au super administrateur.
// Un taux par type de structure, des exceptions avec leur motif, l'historique ;
// les releves d'un mois, leur arret une fois le mois fini, les regularisations.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import type { CommissionsView, ReleveAdminView, ReleveMensuelView, TypeStructure } from '@baobaoheath/shared-types';
import { ArgentService } from '../../../core/services/argent.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { ReleveMensuelComponent } from '../../../shared/components/argent-structure/releve-mensuel.component';

/** Un pourcentage saisi (2,5) en points de base (250). */
export function versBp(pourcent: string | number): number | null {
  const n = Number(String(pourcent).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 50) return null;
  return Math.round(n * 100);
}

/** Le mois precedent, celui qu'on arrete au debut du mois. */
export function moisPrecedent(maintenant = new Date()): string {
  const d = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 7);
}

@Component({
  selector: 'app-argent-admin',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, TranslatePipe, ReleveMensuelComponent],
  templateUrl: './argent-admin.component.html',
  styleUrl: './argent-admin.component.scss',
})
export class ArgentAdminComponent implements OnInit {
  private readonly argent = inject(ArgentService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly commissions = signal<CommissionsView | null>(null);
  readonly saisies = signal<Partial<Record<TypeStructure, string>>>({});
  readonly exception = signal({ idStructure: '', pourcent: '', motif: '' });
  readonly mois = signal(moisPrecedent());
  readonly releves = signal<ReleveAdminView[]>([]);
  readonly detail = signal<ReleveMensuelView | null>(null);
  readonly regularisation = signal({ idStructure: '', montant: '', motif: '' });
  readonly envoi = signal(false);

  ngOnInit(): void {
    this.argent.commissions().subscribe({ next: (r) => this.commissions.set(r.data ?? null), error: (e) => this.erreur(e) });
    this.chargerReleves();
  }

  pourcent(bp: number | null): string {
    return bp === null ? '—' : `${(bp / 100).toLocaleString('fr-FR')} %`;
  }

  saisir(type: TypeStructure, valeur: string): void {
    this.saisies.set({ ...this.saisies(), [type]: valeur });
  }

  fixerType(type: TypeStructure): void {
    const bp = versBp(this.saisies()[type] ?? '');
    if (bp === null) { this.toastr.error(this.i18n.t('ARGENT.TAUX_INVALIDE')); return; }
    this.envoyer({ typeStructure: type, tauxBp: bp });
  }

  champException(champ: 'idStructure' | 'pourcent' | 'motif', valeur: string): void {
    this.exception.set({ ...this.exception(), [champ]: valeur });
  }

  fixerException(): void {
    const e = this.exception();
    const bp = versBp(e.pourcent);
    if (!e.idStructure.trim() || bp === null || e.motif.trim().length < 5) { this.toastr.error(this.i18n.t('ARGENT.EXCEPTION_INCOMPLETE')); return; }
    this.envoyer({ idStructure: e.idStructure.trim(), tauxBp: bp, motif: e.motif.trim() }, () => this.exception.set({ idStructure: '', pourcent: '', motif: '' }));
  }

  retirerException(idStructure: string): void {
    this.envoyer({ idStructure, tauxBp: null });
  }

  private envoyer(dto: Parameters<ArgentService['fixerCommission']>[0], apres?: () => void): void {
    if (this.envoi()) return;
    this.envoi.set(true);
    this.argent.fixerCommission(dto).subscribe({
      next: (r) => { this.envoi.set(false); this.commissions.set(r.data ?? null); this.saisies.set({}); apres?.(); this.toastr.success(this.i18n.t('ARGENT.TAUX_ENREGISTRE')); },
      error: (e) => this.erreur(e),
    });
  }

  changerMois(mois: string): void {
    this.mois.set(mois);
    this.detail.set(null);
    this.chargerReleves();
  }

  chargerReleves(): void {
    if (!/^\d{4}-\d{2}$/.test(this.mois())) return;
    this.argent.relevesDuMois(this.mois()).subscribe({ next: (r) => this.releves.set(r.data ?? []), error: () => this.releves.set([]) });
  }

  voir(idStructure: string): void {
    this.argent.releveAdmin(this.mois(), idStructure).subscribe({ next: (r) => this.detail.set(r.data ?? null), error: (e) => this.erreur(e) });
  }

  arreter(): void {
    if (this.envoi()) return;
    this.envoi.set(true);
    this.argent.arreterMois(this.mois()).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.toastr.success(this.i18n.t('ARGENT.ARRETES', { n: String(r.data?.arretes ?? 0) }));
        this.chargerReleves();
      },
      error: (e) => this.erreur(e),
    });
  }

  champRegularisation(champ: 'idStructure' | 'montant' | 'motif', valeur: string): void {
    this.regularisation.set({ ...this.regularisation(), [champ]: valeur });
  }

  ajouterRegularisation(): void {
    const g = this.regularisation();
    const montant = Number(g.montant);
    if (!g.idStructure || !Number.isInteger(montant) || montant === 0 || g.motif.trim().length < 5 || this.envoi()) return;
    this.envoi.set(true);
    this.argent.ajouterRegularisation({ idStructure: g.idStructure, montantGnf: montant, motif: g.motif.trim() }).subscribe({
      next: () => {
        this.envoi.set(false);
        this.regularisation.set({ idStructure: '', montant: '', motif: '' });
        this.toastr.success(this.i18n.t('ARGENT.REGULARISATION_OK'));
        this.chargerReleves();
      },
      error: (e) => this.erreur(e),
    });
  }

  private erreur(e: { error?: { message?: string } }): void {
    this.envoi.set(false);
    this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR'));
  }
}
