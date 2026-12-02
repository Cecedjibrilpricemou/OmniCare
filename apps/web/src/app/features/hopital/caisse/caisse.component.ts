// features/hopital/caisse — la caisse de l'etablissement (l'argent des
// cliniques, lot 3, 2026-12-02).
//
// Le caissier (ou l'accueil) ouvre sa caisse avec un fond, encaisse les
// factures des visites, accorde une remise dans la limite fixee par
// l'administrateur (au-dela, l'accord de l'administrateur par son mot de
// passe), annule un encaissement avec cet accord, imprime le recu, et ferme sa
// caisse le soir en comptant les especes.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type {
  EncaissementVisiteView,
  FactureACaisserView,
  FactureCaisseView,
  ModePaiement,
  SessionCaisseCliniqueView,
} from '@baobaoheath/shared-types';

import { CaisseCliniqueService } from '../../../core/services/caisse-clinique.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-caisse-clinique',
  standalone: true,
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './caisse.component.html',
  styleUrl: './caisse.component.scss',
})
export class CaisseComponent implements OnInit {
  private readonly caisse = inject(CaisseCliniqueService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly modes: ModePaiement[] = ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO'];
  readonly enCours = signal(false);

  // ── La session ────────────────────────────────────────────────────
  readonly session = signal<SessionCaisseCliniqueView | null>(null);
  readonly sessionChargee = signal(false);
  readonly fond = signal<number | null>(0);
  readonly fermeture = signal(false);
  readonly compte = signal<number | null>(null);
  readonly motifEcart = signal('');
  readonly ouverte = computed(() => this.session()?.statut === 'OUVERTE');
  readonly ecartPrevu = computed(() => {
    const s = this.session();
    const c = this.compte();
    return s && c !== null ? c - s.montantTheoriqueGnf : null;
  });

  // ── Les factures ──────────────────────────────────────────────────
  readonly recherche = signal('');
  readonly factures = signal<FactureACaisserView[]>([]);
  readonly facture = signal<FactureCaisseView | null>(null);

  // Encaisser
  readonly montant = signal<number | null>(null);
  readonly mode = signal<ModePaiement>('ESPECES');
  readonly reference = signal('');
  readonly dernierRecu = signal<string | null>(null);
  readonly peutEncaisser = computed(() => {
    const f = this.facture();
    const m = this.montant();
    if (!f || !this.ouverte() || this.enCours() || m === null || !Number.isInteger(m) || m <= 0 || m > f.resteGnf) return false;
    return this.mode() === 'ESPECES' || this.reference().trim().length >= 4;
  });

  // Remise
  readonly remiseOuverte = signal(false);
  readonly remise = signal<number | null>(null);
  readonly motifRemise = signal('');
  readonly accordTelephone = signal('');
  readonly accordMotDePasse = signal('');
  /** La remise demandee depasse-t-elle ce que le caissier peut faire seul ? */
  readonly remiseAuDelaDuPlafond = computed(() => {
    const f = this.facture();
    const r = this.remise() ?? 0;
    return !!f && f.totalGnf > 0 && (r * 100) / f.totalGnf > f.plafondRemisePourcent;
  });

  // Annulation
  readonly aAnnuler = signal<EncaissementVisiteView | null>(null);
  readonly motifAnnulation = signal('');

  ngOnInit(): void {
    this.chargerSession();
    this.chercher();
  }

  libelleMode(m: ModePaiement): string {
    return this.i18n.t(`PATIENT.PAIEMENTS.MODE_${m}`);
  }

  // ── Session ───────────────────────────────────────────────────────
  chargerSession(): void {
    this.caisse.maCaisse().subscribe({
      next: (r) => { this.session.set(r.data ?? null); this.sessionChargee.set(true); },
      error: () => this.sessionChargee.set(true),
    });
  }

  ouvrir(): void {
    const fond = this.fond();
    if (fond === null || !Number.isInteger(fond) || fond < 0 || this.enCours()) return;
    this.enCours.set(true);
    this.caisse.ouvrir({ montantOuvertureGnf: fond }).subscribe({
      next: (r) => { this.enCours.set(false); this.session.set(r.data ?? null); this.toastr.success(this.i18n.t('HOPITAL.CAISSE.OUVERTE_OK')); },
      error: (e) => this.erreur(e),
    });
  }

  fermer(): void {
    const c = this.compte();
    const ecart = this.ecartPrevu();
    if (c === null || !Number.isInteger(c) || c < 0 || this.enCours()) return;
    if (ecart !== 0 && this.motifEcart().trim().length < 5) return;
    this.enCours.set(true);
    this.caisse.cloturer({ montantCompteGnf: c, ...(ecart !== 0 ? { motifEcart: this.motifEcart().trim() } : {}) }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.session.set(r.data ?? null);
        this.fermeture.set(false);
        this.toastr.success(this.i18n.t('HOPITAL.CAISSE.FERMEE_OK'));
      },
      error: (e) => this.erreur(e),
    });
  }

  // ── Factures ──────────────────────────────────────────────────────
  chercher(): void {
    this.caisse.factures(this.recherche()).subscribe({
      next: (r) => this.factures.set(r.data ?? []),
      error: () => this.factures.set([]),
    });
  }

  choisir(id: string): void {
    this.caisse.facture(id).subscribe({
      next: (r) => this.afficher(r.data ?? null),
      error: (e) => this.erreur(e),
    });
  }

  private afficher(f: FactureCaisseView | null): void {
    this.facture.set(f);
    this.montant.set(f?.resteGnf ?? null);
    this.mode.set(f?.modesAcceptes.includes('ESPECES') ? 'ESPECES' : (f?.modesAcceptes[0] ?? 'ESPECES'));
    this.reference.set('');
    this.remiseOuverte.set(false);
    this.aAnnuler.set(null);
  }

  encaisser(): void {
    const f = this.facture();
    if (!f || !this.peutEncaisser()) return;
    this.enCours.set(true);
    this.caisse.encaisser(f.id, {
      montantGnf: this.montant()!,
      modePaiement: this.mode(),
      ...(this.mode() !== 'ESPECES' ? { referenceTransaction: this.reference().trim() } : {}),
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        const maj = r.data ?? null;
        this.afficher(maj);
        const recu = maj?.encaissements.filter((e) => !e.annule).at(-1);
        this.dernierRecu.set(recu?.id ?? null);
        this.toastr.success(this.i18n.t('HOPITAL.CAISSE.ENCAISSE_OK'));
        this.chargerSession();
        this.chercher();
      },
      error: (e) => this.erreur(e),
    });
  }

  imprimerRecu(id: string): void {
    this.caisse.ouvrirRecu(id);
  }

  ouvrirRemise(): void {
    const f = this.facture();
    this.remise.set(f?.remiseGnf ?? 0);
    this.motifRemise.set(f?.motifRemise ?? '');
    this.accordTelephone.set('');
    this.accordMotDePasse.set('');
    this.remiseOuverte.set(true);
  }

  peutRemettre(): boolean {
    const r = this.remise();
    if (this.enCours() || r === null || !Number.isInteger(r) || r < 0 || this.motifRemise().trim().length < 3) return false;
    return !this.remiseAuDelaDuPlafond() || (this.accordTelephone().trim().length >= 6 && this.accordMotDePasse().length > 0);
  }

  accorderRemise(): void {
    const f = this.facture();
    if (!f || !this.peutRemettre()) return;
    this.enCours.set(true);
    this.caisse.remise(f.id, {
      montantGnf: this.remise()!,
      motif: this.motifRemise().trim(),
      ...(this.remiseAuDelaDuPlafond() ? { autorisation: { telephone: this.accordTelephone().trim(), motDePasse: this.accordMotDePasse() } } : {}),
    }).subscribe({
      next: (r) => { this.enCours.set(false); this.afficher(r.data ?? null); this.toastr.success(this.i18n.t('HOPITAL.CAISSE.REMISE_OK')); this.chercher(); },
      error: (e) => this.erreur(e),
    });
  }

  demanderAnnulation(e: EncaissementVisiteView): void {
    this.motifAnnulation.set('');
    this.accordTelephone.set('');
    this.accordMotDePasse.set('');
    this.aAnnuler.set(e);
  }

  peutAnnuler(): boolean {
    return !this.enCours() && this.motifAnnulation().trim().length >= 3 && this.accordTelephone().trim().length >= 6 && this.accordMotDePasse().length > 0;
  }

  annuler(): void {
    const e = this.aAnnuler();
    if (!e || !this.peutAnnuler()) return;
    this.enCours.set(true);
    this.caisse.annulerEncaissement(e.id, {
      motif: this.motifAnnulation().trim(),
      autorisation: { telephone: this.accordTelephone().trim(), motDePasse: this.accordMotDePasse() },
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        this.afficher(r.data ?? null);
        this.toastr.success(this.i18n.t('HOPITAL.CAISSE.ANNULE_OK'));
        this.chargerSession();
        this.chercher();
      },
      error: (err) => this.erreur(err),
    });
  }

  private erreur(e: unknown): void {
    this.enCours.set(false);
    this.accordMotDePasse.set('');
    const r = e as { error?: { error?: string } };
    this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
