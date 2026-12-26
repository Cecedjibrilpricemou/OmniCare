// R5 (2026-12-26) : l'argent de la pharmacie, au titulaire.
// Ce qu'elle doit a ses fournisseurs, ce qu'elle depense, ce qu'elle gagne
// chaque mois ; l'export pour le comptable ; la cloture d'un mois fini.
import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ToastrService } from 'ngx-toastr';
import type {
  CategorieDepense, DepenseProgrammeeView, DepensesMoisView, DetteFournisseurView, DettesFournisseursView, ModeReglement, ResultatMoisView,
} from '@baobaoheath/shared-types';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

export const CATEGORIES: CategorieDepense[] = ['LOYER', 'SALAIRES', 'ELECTRICITE', 'EAU', 'INTERNET_TELEPHONE', 'TRANSPORT', 'ENTRETIEN', 'IMPOTS_TAXES', 'FOURNITURES', 'AUTRE'];
export const MODES: ModeReglement[] = ['ESPECES', 'ORANGE_MONEY', 'MTN_MOMO', 'VIREMENT', 'CHEQUE'];

/** Le mois en cours, AAAA-MM (Conakry est a UTC). */
export function moisCourant(maintenant = new Date()): string {
  return maintenant.toISOString().slice(0, 7);
}

/** Un montant saisi (« 1 500 000 ») en entier, ou null. */
export function montantSaisi(v: string | number): number | null {
  const n = Number(String(v).replace(/[\s\u00a0.]/g, ''));
  return Number.isInteger(n) && n > 0 ? n : null;
}

type Onglet = 'DETTES' | 'DEPENSES' | 'RESULTAT';
type Reglement = { idFournisseur: string; idApprovisionnement: string; montant: string; mode: ModeReglement; reference: string };

@Component({
  selector: 'app-comptes',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, TranslatePipe],
  templateUrl: './comptes.component.html',
  styleUrl: './comptes.component.scss',
})
export class ComptesComponent implements OnInit {
  private readonly service = inject(PharmacienService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly categories = CATEGORIES;
  readonly modes = MODES;
  readonly onglet = signal<Onglet>('DETTES');
  readonly mois = signal(moisCourant());
  readonly envoi = signal(false);

  readonly dettes = signal<DettesFournisseursView | null>(null);
  readonly reglement = signal<Reglement | null>(null);

  readonly depenses = signal<DepensesMoisView | null>(null);
  readonly nouvelle = signal({ categorie: 'LOYER' as CategorieDepense, libelle: '', montant: '', date: new Date().toISOString().slice(0, 10) });
  readonly programmee = signal({ categorie: 'LOYER' as CategorieDepense, libelle: '', montant: '', jour: '5' });

  readonly resultat = signal<ResultatMoisView | null>(null);
  readonly motifReouverture = signal('');

  ngOnInit(): void {
    this.chargerDettes();
  }

  ouvrir(o: Onglet): void {
    this.onglet.set(o);
    if (o === 'DETTES') this.chargerDettes();
    if (o === 'DEPENSES') this.chargerDepenses();
    if (o === 'RESULTAT') this.chargerResultat();
  }

  changerMois(m: string): void {
    if (!/^\d{4}-\d{2}$/.test(m)) return;
    this.mois.set(m);
    if (this.onglet() === 'DEPENSES') this.chargerDepenses();
    if (this.onglet() === 'RESULTAT') this.chargerResultat();
  }

  // ── Dettes ──
  chargerDettes(): void {
    this.service.dettesFournisseurs().subscribe({ next: (r) => this.dettes.set(r.data ?? null), error: (e) => this.erreur(e) });
  }

  preparerReglement(f: DetteFournisseurView, idApprovisionnement = ''): void {
    const facture = f.factures.find((x) => x.idApprovisionnement === idApprovisionnement);
    this.reglement.set({ idFournisseur: f.idFournisseur, idApprovisionnement, montant: String(facture?.resteGnf ?? Math.max(0, f.soldeGnf)), mode: 'ESPECES', reference: '' });
  }

  champReglement<K extends keyof Reglement>(champ: K, valeur: Reglement[K]): void {
    const r = this.reglement();
    if (r) this.reglement.set({ ...r, [champ]: valeur });
  }

  regler(): void {
    const r = this.reglement();
    const montant = r ? montantSaisi(r.montant) : null;
    if (!r || montant === null) { this.toastr.error(this.i18n.t('COMPTES.MONTANT_INVALIDE')); return; }
    if (this.envoi()) return;
    this.envoi.set(true);
    this.service.payerFournisseur({
      idFournisseur: r.idFournisseur, montantGnf: montant, mode: r.mode,
      ...(r.idApprovisionnement ? { idApprovisionnement: r.idApprovisionnement } : {}),
      ...(r.reference.trim() ? { reference: r.reference.trim() } : {}),
    }).subscribe({
      next: () => { this.envoi.set(false); this.reglement.set(null); this.toastr.success(this.i18n.t('COMPTES.REGLEMENT_OK')); this.chargerDettes(); },
      error: (e) => this.erreur(e),
    });
  }

  // ── Depenses ──
  chargerDepenses(): void {
    this.service.depensesDuMois(this.mois()).subscribe({ next: (r) => this.depenses.set(r.data ?? null), error: (e) => this.erreur(e) });
  }

  champNouvelle(champ: 'categorie' | 'libelle' | 'montant' | 'date', valeur: string): void {
    this.nouvelle.set({ ...this.nouvelle(), [champ]: valeur });
  }

  ajouterDepense(): void {
    const n = this.nouvelle();
    const montant = montantSaisi(n.montant);
    if (montant === null || n.libelle.trim().length < 2) { this.toastr.error(this.i18n.t('COMPTES.DEPENSE_INCOMPLETE')); return; }
    if (this.envoi()) return;
    this.envoi.set(true);
    this.service.creerDepense({ categorie: n.categorie, libelle: n.libelle.trim(), montantGnf: montant, dateDepense: n.date }).subscribe({
      next: () => { this.envoi.set(false); this.nouvelle.set({ ...n, libelle: '', montant: '' }); this.toastr.success(this.i18n.t('COMPTES.DEPENSE_OK')); this.chargerDepenses(); },
      error: (e) => this.erreur(e),
    });
  }

  annuler(id: string): void {
    const motif = window.prompt(this.i18n.t('COMPTES.MOTIF_ANNULATION'))?.trim() ?? '';
    if (motif.length < 5) return;
    this.service.annulerDepense(id, motif).subscribe({ next: () => this.chargerDepenses(), error: (e) => this.erreur(e) });
  }

  champProgrammee(champ: 'categorie' | 'libelle' | 'montant' | 'jour', valeur: string): void {
    this.programmee.set({ ...this.programmee(), [champ]: valeur });
  }

  programmer(): void {
    const p = this.programmee();
    const montant = montantSaisi(p.montant);
    const jour = Number(p.jour);
    if (montant === null || p.libelle.trim().length < 2 || !Number.isInteger(jour) || jour < 1 || jour > 28) { this.toastr.error(this.i18n.t('COMPTES.PROGRAMMEE_INCOMPLETE')); return; }
    this.service.creerDepenseProgrammee({ categorie: p.categorie, libelle: p.libelle.trim(), montantGnf: montant, jourDuMois: jour }).subscribe({
      next: () => { this.programmee.set({ ...p, libelle: '', montant: '' }); this.toastr.success(this.i18n.t('COMPTES.PROGRAMMEE_OK')); this.chargerDepenses(); },
      error: (e) => this.erreur(e),
    });
  }

  basculer(p: DepenseProgrammeeView): void {
    this.service.modifierDepenseProgrammee(p.id, { categorie: p.categorie, libelle: p.libelle, montantGnf: p.montantGnf, jourDuMois: p.jourDuMois, actif: !p.actif })
      .subscribe({ next: () => this.chargerDepenses(), error: (e) => this.erreur(e) });
  }

  // ── Resultat ──
  chargerResultat(): void {
    this.service.resultatDuMois(this.mois()).subscribe({ next: (r) => this.resultat.set(r.data ?? null), error: (e) => this.erreur(e) });
  }

  cloturer(): void {
    if (this.envoi()) return;
    this.envoi.set(true);
    this.service.actionMois(this.mois(), 'cloturer').subscribe({
      next: (r) => { this.envoi.set(false); this.resultat.set(r.data ?? null); this.toastr.success(this.i18n.t('COMPTES.CLOTURE_OK')); },
      error: (e) => this.erreur(e),
    });
  }

  rouvrir(): void {
    const motif = this.motifReouverture().trim();
    if (motif.length < 5) { this.toastr.error(this.i18n.t('COMPTES.MOTIF_REQUIS')); return; }
    this.service.actionMois(this.mois(), 'rouvrir', motif).subscribe({
      next: (r) => { this.motifReouverture.set(''); this.resultat.set(r.data ?? null); this.toastr.success(this.i18n.t('COMPTES.REOUVERT_OK')); },
      error: (e) => this.erreur(e),
    });
  }

  exporter(): void {
    this.service.exportComptable(this.mois()).subscribe({
      next: (r) => {
        if (!r.body) return;
        const url = URL.createObjectURL(r.body);
        const a = document.createElement('a');
        a.href = url;
        a.download = `comptes-${this.mois()}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (e) => this.erreur(e),
    });
  }

  private erreur(e: { error?: { message?: string } }): void {
    this.envoi.set(false);
    this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR'));
  }
}
