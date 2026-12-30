// features/hopital/caisse — la caisse de l'etablissement (l'argent des
// cliniques, lot 3, 2026-12-02).
//
// Le caissier (ou l'accueil) ouvre sa caisse avec un fond, encaisse les
// factures des visites, accorde une remise dans la limite fixee par
// l'administrateur (au-dela, l'accord de l'administrateur par son mot de
// passe), annule un encaissement avec cet accord, imprime le recu, et ferme sa
// caisse le soir en comptant les especes.
//
// Lot 3b : pour Orange Money ou MTN, la demande peut partir sur le telephone
// du patient ; l'argent n'est compte qu'une fois confirme par l'operateur.
//
// Lot 7c : la caution d'hospitalisation se verse en avance ; l'hospitalisation
// finie, le trop-percu se rend en especes, au montant calcule par le serveur.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import type {
  EncaissementVisiteView,
  FactureACaisserView,
  FactureARendreView,
  FactureCaisseView,
  ModePaiement,
  SessionCaisseCliniqueView,
} from '@baobaoheath/shared-types';

import { CaisseCliniqueService } from '../../../core/services/caisse-clinique.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { CarteAssuranceCaisseComponent } from './carte-assurance/carte-assurance.component';
import { PermissionsService } from '../../../core/services/permissions.service';
import { messageDErreur } from '../../../shared/utils/erreur-http';
import { ErreurChargementComponent } from '../../../shared/components/erreur-chargement/erreur-chargement.component';

@Component({
  selector: 'app-caisse-clinique',
  standalone: true,
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet, FormsModule, MatButtonModule, TranslatePipe, CarteAssuranceCaisseComponent, ErreurChargementComponent],
  templateUrl: './caisse.component.html',
  styleUrl: './caisse.component.scss',
})
export class CaisseComponent implements OnInit {
  private readonly caisse = inject(CaisseCliniqueService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);
  /** Les metiers de l'etablissement (2026-12-04) : la remise et l'assurance peuvent etre retirees. */
  readonly permissions = inject(PermissionsService);
  /**
   * A1a (2026-12-16) : la meme caisse sert le laboratoire autonome. Depuis le
   * 2026-12-26, la carte d'assurance y est prise aussi, comme au centre et au
   * poste de sante : il suffit d'une convention avec l'assureur.
   */
  readonly assuranceOuverte = computed(() => this.permissions.peut('CAISSE_ASSURANCE'));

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
  /** A2 : le chargement n'a pas abouti ; le message a montrer. */
  readonly erreurChargement = signal<string | null>(null);
  readonly facture = signal<FactureCaisseView | null>(null);

  // Encaisser
  readonly montant = signal<number | null>(null);
  readonly mode = signal<ModePaiement>('ESPECES');
  readonly reference = signal('');
  readonly dernierRecu = signal<string | null>(null);
  /** Lot 3b : envoyer la demande sur le telephone, plutot que noter la reference du SMS. */
  readonly surTelephone = signal(false);
  readonly numeroPayeur = signal('');
  /** Ce qui attend deja la confirmation de l'operateur : on ne le demande pas deux fois. */
  readonly enAttenteGnf = computed(() => (this.facture()?.encaissements ?? [])
    .filter((e) => e.statut === 'EN_ATTENTE').reduce((s, e) => s + e.montantGnf, 0));
  /** Lot 7c : verser la caution d'hospitalisation, plutot que payer la facture. */
  readonly versCaution = signal(false);
  readonly disponibleGnf = computed(() => (this.versCaution()
    ? (this.facture()?.caution?.restanteGnf ?? 0)
    : Math.max(0, (this.facture()?.resteGnf ?? 0) - this.enAttenteGnf())));
  /** Lot 7c : quelque chose a encaisser - la facture, ou la caution. */
  readonly aEncaisser = computed(() => {
    const f = this.facture();
    return !!f && (f.resteGnf > 0 || (f.caution?.restanteGnf ?? 0) > 0);
  });
  // La caution se verse au guichet : especes, ou mobile money avec la reference du SMS.
  readonly parTelephone = computed(() => this.mode() !== 'ESPECES' && !!this.facture()?.paiementTelephone && this.surTelephone() && !this.versCaution());
  readonly peutEncaisser = computed(() => {
    const f = this.facture();
    const m = this.montant();
    if (!f || !this.ouverte() || this.enCours() || m === null || !Number.isInteger(m) || m <= 0 || m > this.disponibleGnf()) return false;
    if (this.mode() === 'ESPECES') return true;
    if (this.parTelephone()) return /^\+?\d{8,15}$/.test(this.numeroPayeur().replace(/\s+/g, ''));
    return this.reference().trim().length >= 4;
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

  // Lot 5 : la carte d'assurance du patient.
  readonly carteOuverte = signal(false);

  // Lot 7c : le trop-percu a rendre.
  readonly aRendre = signal<FactureARendreView[]>([]);
  readonly dernierRendu = signal<string | null>(null);

  // Annulation
  readonly aAnnuler = signal<EncaissementVisiteView | null>(null);
  readonly motifAnnulation = signal('');

  ngOnInit(): void {
    this.permissions.charger();
    this.chargerSession();
    this.chercher();
    this.chargerARendre();
  }

  chargerARendre(): void {
    this.caisse.aRendre().subscribe({
      next: (r) => this.aRendre.set(r.data ?? []),
      error: () => this.aRendre.set([]),
    });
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
      next: (r) => { this.erreurChargement.set(null); this.factures.set(r.data ?? []); },
      // Une liste vide dirait « aucune facture » alors qu'on ne sait pas.
      error: (err) => { this.factures.set([]); this.erreurChargement.set(messageDErreur(err, this.i18n)); },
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
    // Lot 7c : une caution a verser passe d'abord.
    this.versCaution.set((f?.caution?.restanteGnf ?? 0) > 0);
    this.montant.set(f ? this.disponibleGnf() : null);
    this.surTelephone.set(!!f?.paiementTelephone);
    this.numeroPayeur.set('');
    this.mode.set(f?.modesAcceptes.includes('ESPECES') ? 'ESPECES' : (f?.modesAcceptes[0] ?? 'ESPECES'));
    this.reference.set('');
    this.remiseOuverte.set(false);
    this.aAnnuler.set(null);
    this.carteOuverte.set(false);
  }

  encaisser(): void {
    const f = this.facture();
    if (!f || !this.peutEncaisser()) return;
    this.enCours.set(true);
    if (this.parTelephone()) {
      this.caisse.demanderTelephone(f.id, {
        montantGnf: this.montant()!,
        modePaiement: this.mode() as 'ORANGE_MONEY' | 'MTN_MOMO',
        numero: this.numeroPayeur().replace(/\s+/g, ''),
      }).subscribe({
        next: (r) => {
          this.enCours.set(false);
          this.afficher(r.data ?? null);
          // Rien n'attend l'operateur (le mode demo, 2026-12-30) : c'est encaisse.
          const attend = (r.data?.encaissements ?? []).some((e) => e.statut === 'EN_ATTENTE');
          if (attend) this.toastr.info(this.i18n.t('HOPITAL.CAISSE.DEMANDE_ENVOYEE'));
          else this.toastr.success(this.i18n.t('HOPITAL.CAISSE.ENCAISSE_OK'));
        },
        error: (e) => this.erreur(e),
      });
      return;
    }
    this.caisse.encaisser(f.id, {
      montantGnf: this.montant()!,
      modePaiement: this.mode(),
      ...(this.mode() !== 'ESPECES' ? { referenceTransaction: this.reference().trim() } : {}),
      ...(this.versCaution() ? { caution: true } : {}),
    }).subscribe({
      next: (r) => {
        this.enCours.set(false);
        const maj = r.data ?? null;
        this.afficher(maj);
        const recu = maj?.encaissements.filter((e) => !e.annule && e.statut === 'CONFIRME').at(-1);
        this.dernierRecu.set(recu?.id ?? null);
        this.toastr.success(this.i18n.t('HOPITAL.CAISSE.ENCAISSE_OK'));
        this.chargerSession();
        this.chercher();
      },
      error: (e) => this.erreur(e),
    });
  }

  /** Le patient dit avoir confirme : on relit l'etat chez l'operateur. */
  verifier(e: EncaissementVisiteView): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.caisse.verifier(e.id).subscribe({
      next: (r) => {
        this.enCours.set(false);
        const maj = r.data ?? null;
        this.afficher(maj);
        const statut = maj?.encaissements.find((x) => x.id === e.id)?.statut;
        if (statut === 'CONFIRME') {
          this.dernierRecu.set(e.id);
          this.toastr.success(this.i18n.t('HOPITAL.CAISSE.ENCAISSE_OK'));
          this.chargerSession();
          this.chercher();
        } else if (statut === 'ECHOUE') {
          this.toastr.error(this.i18n.t('HOPITAL.CAISSE.PAIEMENT_ECHOUE'));
        } else {
          this.toastr.info(this.i18n.t('HOPITAL.CAISSE.TOUJOURS_EN_ATTENTE'));
        }
      },
      error: (err) => this.erreur(err),
    });
  }

  /** Le patient n'a pas confirme : on abandonne la demande pour en refaire une. */
  abandonner(e: EncaissementVisiteView): void {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.caisse.abandonner(e.id).subscribe({
      next: (r) => { this.enCours.set(false); this.afficher(r.data ?? null); this.chargerSession(); },
      error: (err) => this.erreur(err),
    });
  }

  /** La carte acceptee : la facture revient avec la part de l'assureur. */
  surAssurance(f: FactureCaisseView): void {
    this.afficher(f);
    this.chercher();
  }

  retirerAssurance(): void {
    const f = this.facture();
    if (!f || this.enCours()) return;
    this.enCours.set(true);
    this.caisse.retirerAssurance(f.id).subscribe({
      next: (r) => { this.enCours.set(false); this.afficher(r.data ?? null); this.chercher(); },
      error: (err) => this.erreur(err),
    });
  }

  imprimerRecu(id: string): void {
    this.caisse.ouvrirRecu(id);
  }

  // ── Lot 7c : la caution, le rendu ──────────────────────────────────
  choisirCaution(oui: boolean): void {
    this.versCaution.set(oui);
    this.montant.set(this.disponibleGnf());
  }

  rendre(): void {
    const f = this.facture();
    if (!f || !this.ouverte() || this.enCours() || f.aRendreGnf <= 0) return;
    this.enCours.set(true);
    this.caisse.rendre(f.id).subscribe({
      next: (r) => {
        this.enCours.set(false);
        const maj = r.data ?? null;
        this.afficher(maj);
        this.dernierRendu.set(maj?.rendus.at(-1)?.id ?? null);
        this.toastr.success(this.i18n.t('HOPITAL.CAISSE.RENDU_OK'));
        this.chargerSession();
        this.chargerARendre();
      },
      error: (e) => this.erreur(e),
    });
  }

  imprimerRecuRendu(id: string): void {
    this.caisse.ouvrirRecuRendu(id);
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
