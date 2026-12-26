// PH4 (2026-12-26) : les achats de la pharmacie. Les commandes (preparees
// depuis le seuil, recues en une ou plusieurs livraisons), les fiches
// fournisseur, les retours. Les bons s'impriment depuis leur page.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ToastrService } from 'ngx-toastr';
import type {
  CommandeFournisseurView, FournisseurView, LigneCommandeFournisseurView, PrixFournisseurView, RetourFournisseurView, SuggestionCommandeView,
} from '@baobaoheath/shared-types';
import { AuthService } from '../../../core/services/auth.service';
import { PharmacienService } from '../../../core/services/pharmacien.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

export type Onglet = 'COMMANDES' | 'FOURNISSEURS' | 'RETOURS';
/** Une ligne de la commande en preparation. */
export type Brouillon = { idMedicament: string; produit: string; quantite: number; prix: number; garder: boolean };
/** La saisie d'une ligne a la reception. */
export type Reception = { quantite: number | null; numeroLot: string; datePeremption: string; prix: number | null };

/** Les lignes de la livraison : seules celles qui ont une quantite partent. */
export function lignesRecues(lignes: LigneCommandeFournisseurView[], saisies: Record<string, Reception>) {
  return lignes
    .map((l) => ({ l, s: saisies[l.id] }))
    .filter(({ s }) => s && s.quantite !== null && Number(s.quantite) > 0)
    .map(({ l, s }) => ({
      idLigne: l.id,
      quantite: Number(s!.quantite),
      ...(s!.numeroLot.trim() ? { numeroLot: s!.numeroLot.trim() } : {}),
      ...(s!.datePeremption ? { datePeremption: s!.datePeremption } : {}),
      ...(s!.prix !== null && s!.prix !== undefined ? { prixAchatGnf: Number(s!.prix) } : {}),
    }));
}

const FICHE_VIDE = { id: '', nom: '', telephone: '', email: '', adresse: '', delaiPaiementJours: 0, actif: true };
export type Fiche = typeof FICHE_VIDE;

@Component({
  selector: 'app-achats',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, TranslatePipe],
  templateUrl: './achats.component.html',
  styleUrl: './achats.component.scss',
})
export class AchatsComponent implements OnInit {
  private readonly pharma = inject(PharmacienService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService, { optional: true });

  readonly onglets: Onglet[] = ['COMMANDES', 'FOURNISSEURS', 'RETOURS'];
  readonly titulaire = computed(() => this.auth?.currentUser()?.roleOfficine === 'TITULAIRE');
  readonly onglet = signal<Onglet>('COMMANDES');
  readonly fournisseurs = signal<FournisseurView[]>([]);
  readonly actifs = computed(() => this.fournisseurs().filter((f) => f.actif));
  readonly commandes = signal<CommandeFournisseurView[]>([]);
  readonly retours = signal<RetourFournisseurView[]>([]);
  readonly envoi = signal(false);

  // La commande en preparation.
  readonly brouillon = signal<Brouillon[] | null>(null);
  readonly idFournisseur = signal('');
  readonly note = signal('');
  readonly prix = signal<{ idMedicament: string; liste: PrixFournisseurView[] } | null>(null);
  readonly montantBrouillon = computed(() => (this.brouillon() ?? []).filter((l) => l.garder).reduce((t, l) => t + l.quantite * l.prix, 0));

  // La reception.
  readonly enReception = signal<string | null>(null);
  readonly saisies = signal<Record<string, Reception>>({});
  readonly numeroFacture = signal('');
  readonly dateFacture = signal(new Date().toISOString().slice(0, 10));

  // La fiche.
  readonly fiche = signal<Fiche | null>(null);

  ngOnInit(): void {
    this.chargerTout();
  }

  chargerTout(): void {
    this.pharma.fournisseurs().subscribe({ next: (r) => this.fournisseurs.set(r.data ?? []), error: () => this.fournisseurs.set([]) });
    this.pharma.commandesFournisseur().subscribe({ next: (r) => this.commandes.set(r.data ?? []), error: () => this.commandes.set([]) });
    this.pharma.retoursFournisseur().subscribe({ next: (r) => this.retours.set(r.data ?? []), error: () => this.retours.set([]) });
  }

  // ── Commande ───────────────────────────────────────────────────────
  preparer(): void {
    this.pharma.suggestionCommande().subscribe({
      next: (r) => {
        const s: SuggestionCommandeView[] = r.data ?? [];
        this.brouillon.set(s.map((x) => ({ idMedicament: x.idMedicament, produit: x.produit, quantite: x.quantiteProposee, prix: x.dernierPrixGnf ?? 0, garder: true })));
        const habituel = this.actifs().find((f) => s.some((x) => x.dernierFournisseur === f.nom));
        this.idFournisseur.set(habituel?.id ?? this.actifs()[0]?.id ?? '');
        if (s.length === 0) this.toastr.info(this.i18n.t('ACHATS.RIEN_SOUS_SEUIL'));
      },
      error: (e) => this.erreur(e),
    });
  }

  modifierLigne(i: number, champ: 'quantite' | 'prix' | 'garder', valeur: number | boolean): void {
    const b = [...(this.brouillon() ?? [])];
    b[i] = { ...b[i]!, [champ]: valeur } as Brouillon;
    this.brouillon.set(b);
  }

  voirPrix(idMedicament: string): void {
    if (this.prix()?.idMedicament === idMedicament) { this.prix.set(null); return; }
    this.pharma.comparerPrix(idMedicament).subscribe({
      next: (r) => this.prix.set({ idMedicament, liste: r.data ?? [] }),
      error: (e) => this.erreur(e),
    });
  }

  creerCommande(): void {
    const lignes = (this.brouillon() ?? []).filter((l) => l.garder && Number(l.quantite) > 0)
      .map((l) => ({ idMedicament: l.idMedicament, quantite: Number(l.quantite), prixUnitaireGnf: Number(l.prix) || 0 }));
    if (!this.idFournisseur() || lignes.length === 0 || this.envoi()) return;
    this.envoi.set(true);
    this.pharma.creerCommandeFournisseur({ idFournisseur: this.idFournisseur(), lignes, ...(this.note().trim() ? { note: this.note().trim() } : {}) }).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.brouillon.set(null);
        this.note.set('');
        this.toastr.success(this.i18n.t('ACHATS.COMMANDE_PREPAREE'));
        if (r.data) this.commandes.set([r.data, ...this.commandes()]);
      },
      error: (e) => this.erreur(e),
    });
  }

  action(c: CommandeFournisseurView, action: 'envoyer' | 'annuler' | 'solder'): void {
    if (this.envoi()) return;
    this.envoi.set(true);
    this.pharma.actionCommandeFournisseur(c.id, action).subscribe({
      next: (r) => { this.envoi.set(false); this.remplacer(r.data); },
      error: (e) => this.erreur(e),
    });
  }

  ouvrirReception(c: CommandeFournisseurView): void {
    if (this.enReception() === c.id) { this.enReception.set(null); return; }
    this.enReception.set(c.id);
    const s: Record<string, Reception> = {};
    for (const l of c.lignes) {
      const reste = l.quantiteCommandee - l.quantiteRecue;
      if (reste > 0) s[l.id] = { quantite: reste, numeroLot: '', datePeremption: '', prix: l.prixUnitaireGnf };
    }
    this.saisies.set(s);
    this.numeroFacture.set('');
  }

  saisir(idLigne: string, champ: keyof Reception, valeur: string | number | null): void {
    const s = this.saisies();
    this.saisies.set({ ...s, [idLigne]: { ...s[idLigne]!, [champ]: valeur } });
  }

  recevoir(c: CommandeFournisseurView): void {
    const lignes = lignesRecues(c.lignes, this.saisies());
    if (lignes.length === 0 || !this.dateFacture() || this.envoi()) return;
    this.envoi.set(true);
    this.pharma.recevoirCommandeFournisseur(c.id, {
      dateFacture: this.dateFacture(), lignes, ...(this.numeroFacture().trim() ? { numeroFacture: this.numeroFacture().trim() } : {}),
    }).subscribe({
      next: (r) => {
        this.envoi.set(false);
        this.enReception.set(null);
        this.remplacer(r.data);
        this.toastr.success(this.i18n.t(r.data?.statut === 'RECUE' ? 'ACHATS.RECUE' : 'ACHATS.RECUE_EN_PARTIE'));
      },
      error: (e) => this.erreur(e),
    });
  }

  imprimer(type: 'commande' | 'retour', id: string): void {
    void this.router.navigate(['/pharmacien/achats/bon', type, id]);
  }

  // ── Fournisseurs ───────────────────────────────────────────────────
  nouvelleFiche(): void {
    this.fiche.set({ ...FICHE_VIDE });
  }

  editerFiche(f: FournisseurView): void {
    this.fiche.set({ id: f.id, nom: f.nom, telephone: f.telephone ?? '', email: f.email ?? '', adresse: f.adresse ?? '', delaiPaiementJours: f.delaiPaiementJours, actif: f.actif });
  }

  champFiche(champ: keyof Fiche, valeur: string | number | boolean): void {
    this.fiche.set({ ...this.fiche()!, [champ]: valeur });
  }

  enregistrerFiche(): void {
    const f = this.fiche();
    if (!f || f.nom.trim().length < 2 || this.envoi()) return;
    const dto = {
      nom: f.nom.trim(), telephone: f.telephone.trim() || null, email: f.email.trim() || null, adresse: f.adresse.trim() || null,
      delaiPaiementJours: Number(f.delaiPaiementJours) || 0, actif: f.actif,
    };
    this.envoi.set(true);
    (f.id ? this.pharma.modifierFournisseur(f.id, dto) : this.pharma.creerFournisseur(dto)).subscribe({
      next: () => { this.envoi.set(false); this.fiche.set(null); this.toastr.success(this.i18n.t('ACHATS.FICHE_ENREGISTREE')); this.chargerTout(); },
      error: (e) => this.erreur(e),
    });
  }

  private remplacer(c: CommandeFournisseurView | undefined): void {
    if (!c) return;
    this.commandes.set(this.commandes().map((x) => (x.id === c.id ? c : x)));
  }

  private erreur(e: { error?: { message?: string } }): void {
    this.envoi.set(false);
    this.toastr.error(e?.error?.message ?? this.i18n.t('COMMON.ERROR'));
  }
}
