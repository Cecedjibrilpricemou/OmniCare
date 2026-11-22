// features/admin/demandes-produits/demandes-produits.component.ts
//
// Les demandes d'ajout au catalogue national, venues des pharmacies.
//
// Une liste a gauche, la demande ouverte a droite. Le super admin verifie le
// produit contre le registre, puis :
//   - l'ajoute au catalogue, pour tout le pays, en corrigeant au besoin ce
//     que la pharmacie a ecrit ;
//   - ou rattache la demande a un produit deja la : ceux qui ressemblent sont
//     montres, la meme AMM en tete, pour ne pas creer de doublon ;
//   - ou la refuse, toujours avec un motif, que la pharmacie lira.
import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ToastrService } from 'ngx-toastr';
import type { AccepterDemandeProduitDto, DemandeProduitView, StatutDemandeProduit, SuggestionProduitView } from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';
import { I18nService } from '../../../shared/services/i18n.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';

/** Le produit tel qu'il entrera au catalogue : la demande, corrigee au besoin. */
interface FicheProduit {
  libelle: string; dci: string; forme: string; dosage: string;
  nomCommercial: string; numeroAmm: string; classeTherapeutique: string;
  prixUnitaireGnf: number | null; listeEssentielle: boolean; estReglemente: boolean;
}

@Component({
  selector: 'app-admin-demandes-produits',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe, MatButtonModule, MatCardModule, MatFormFieldModule, MatIconModule, MatInputModule, MatProgressSpinnerModule],
  templateUrl: './demandes-produits.component.html',
  styleUrl: './demandes-produits.component.scss',
})
export class DemandesProduitsAdminComponent implements OnInit {
  private readonly admin = inject(AdminService);
  private readonly i18n = inject(I18nService);
  private readonly toastr = inject(ToastrService);

  readonly filtres: StatutDemandeProduit[] = ['EN_ATTENTE', 'ACCEPTEE', 'REFUSEE'];

  readonly filtre = signal<StatutDemandeProduit>('EN_ATTENTE');
  readonly demandes = signal<DemandeProduitView[]>([]);
  readonly chargement = signal(true);
  readonly erreur = signal('');
  readonly ouverte = signal<DemandeProduitView | null>(null);
  readonly enCours = signal(false);
  fiche: FicheProduit | null = null;
  motif = '';

  constructor(iconRegistry: MatIconRegistry) {
    iconRegistry.registerFontClassAlias('pi', 'pi');
  }

  ngOnInit() {
    this.charger();
  }

  choisirFiltre(f: StatutDemandeProduit) {
    this.filtre.set(f);
    this.ouvrir(null);
    this.charger();
  }

  charger() {
    this.chargement.set(true);
    this.erreur.set('');
    this.admin.demandesProduit(this.filtre()).subscribe({
      next: (res) => {
        this.demandes.set(res.data ?? []);
        this.chargement.set(false);
      },
      error: (err) => {
        this.chargement.set(false);
        this.erreur.set(this.messageDe(err));
      },
    });
  }

  ouvrir(d: DemandeProduitView | null) {
    this.ouverte.set(d);
    this.motif = '';
    this.fiche = d && d.statut === 'EN_ATTENTE' ? {
      libelle: d.libelle, dci: d.dci, forme: d.forme, dosage: d.dosage,
      nomCommercial: d.nomCommercial ?? '', numeroAmm: d.numeroAmm ?? '', classeTherapeutique: '',
      prixUnitaireGnf: null, listeEssentielle: false, estReglemente: false,
    } : null;
  }

  peutAjouter(): boolean {
    const f = this.fiche;
    return !!f && !this.enCours() && [f.libelle, f.dci, f.forme, f.dosage].every((v) => v.trim().length > 0)
      && (f.prixUnitaireGnf === null || f.prixUnitaireGnf >= 0);
  }

  ajouterAuCatalogue() {
    const f = this.fiche;
    if (!f || !this.peutAjouter()) return;
    const dto: AccepterDemandeProduitDto = {
      libelle: f.libelle.trim(), dci: f.dci.trim(), forme: f.forme.trim(), dosage: f.dosage.trim(),
      listeEssentielle: f.listeEssentielle, estReglemente: f.estReglemente,
      ...(f.nomCommercial.trim() ? { nomCommercial: f.nomCommercial.trim() } : {}),
      ...(f.numeroAmm.trim() ? { numeroAmm: f.numeroAmm.trim() } : {}),
      ...(f.classeTherapeutique.trim() ? { classeTherapeutique: f.classeTherapeutique.trim() } : {}),
      ...(f.prixUnitaireGnf !== null ? { prixUnitaireGnf: Math.round(f.prixUnitaireGnf) } : {}),
    };
    this.decider(this.admin.accepterDemandeProduit(this.ouverte()!.id, dto), 'ADMIN.DEMANDES_PRODUIT.AJOUTEE');
  }

  rattacher(s: SuggestionProduitView) {
    if (this.enCours()) return;
    this.decider(this.admin.accepterDemandeProduit(this.ouverte()!.id, { idMedicamentExistant: s.id }), 'ADMIN.DEMANDES_PRODUIT.RATTACHEE');
  }

  peutRefuser(): boolean {
    return !this.enCours() && this.motif.trim().length >= 5;
  }

  refuser() {
    if (!this.peutRefuser()) return;
    this.decider(this.admin.refuserDemandeProduit(this.ouverte()!.id, this.motif.trim()), 'ADMIN.DEMANDES_PRODUIT.REFUSEE');
  }

  /** Une decision prise sort la demande de la file d'attente. */
  private decider(appel: ReturnType<AdminService['refuserDemandeProduit']>, cleSucces: string) {
    this.enCours.set(true);
    appel.subscribe({
      next: () => {
        this.enCours.set(false);
        this.toastr.success(this.i18n.t(cleSucces));
        this.ouvrir(null);
        this.charger();
      },
      error: (err) => {
        this.enCours.set(false);
        this.toastr.error(this.messageDe(err));
      },
    });
  }

  private messageDe(err: unknown): string {
    const e = err as { error?: { error?: string; message?: string } };
    return e?.error?.error ?? e?.error?.message ?? this.i18n.t('ADMIN.DEMANDES_PRODUIT.ERR');
  }
}
