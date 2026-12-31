// features/admin/bilans/bilans-admin.component.ts
//
// Les bilans des structures (2026-12-31). Ce que chaque structure a encaisse
// par paiement mobile sur la plateforme, sur un mois, un trimestre ou une
// annee : la base des reversements de fin de mois.
//
// La page s'ouvre sur le mois dernier. Un clic sur un type (Pharmacies,
// Cliniques...) ne garde que ses structures et leur total ; un clic sur une
// structure ouvre son detail, par origine du paiement puis par mois (ou par
// jour pour un mois). Lecture seule : rien n'est verse d'ici.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import type {
  BilanLigneStructureView, BilanMoisView, BilanSourceView, BilanStructureView, BilanStructuresView, ChiffresBilanView,
  JourReleveView, TypePeriodeBilan, TypeStructure,
} from '@baobaoheath/shared-types';
import { ArgentService } from '../../../core/services/argent.service';
import { ColonneExport, ExportListeComponent } from '../../../shared/components/export-liste/export-liste.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';

export interface ChoixPeriode {
  type: TypePeriodeBilan;
  annee: number;
  /** 1 a 12. */
  mois: number;
  /** 1 a 4. */
  trimestre: number;
}

/** Le mois dernier : celui qu'on reverse au debut du mois. */
export function choixParDefaut(maintenant = new Date()): ChoixPeriode {
  const d = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth() - 1, 1));
  const mois = d.getUTCMonth() + 1;
  return { type: 'MOIS', annee: d.getUTCFullYear(), mois, trimestre: Math.ceil(mois / 3) };
}

/** AAAA-MM, AAAA-T1 a AAAA-T4, ou AAAA : ce que l'API attend. */
export function periodeChoisie(c: ChoixPeriode): string {
  if (c.type === 'ANNEE') return String(c.annee);
  if (c.type === 'TRIMESTRE') return `${c.annee}-T${c.trimestre}`;
  return `${c.annee}-${String(c.mois).padStart(2, '0')}`;
}

@Component({
  selector: 'app-bilans-admin',
  standalone: true,
  imports: [DecimalPipe, TranslatePipe, ExportListeComponent],
  templateUrl: './bilans-admin.component.html',
  styleUrl: './bilans-admin.component.scss',
})
export class BilansAdminComponent implements OnInit {
  private readonly argent = inject(ArgentService);
  private readonly i18n = inject(I18nService);

  readonly typesPeriode: TypePeriodeBilan[] = ['MOIS', 'TRIMESTRE', 'ANNEE'];
  readonly moisListe = Array.from({ length: 12 }, (_, i) => i + 1);
  readonly trimestres = [1, 2, 3, 4];
  readonly annees: number[];

  readonly choix = signal<ChoixPeriode>(choixParDefaut());
  readonly periode = computed(() => periodeChoisie(this.choix()));
  readonly bilan = signal<BilanStructuresView | null>(null);
  readonly chargement = signal(true);
  readonly erreur = signal('');
  readonly filtreType = signal<TypeStructure | null>(null);
  readonly detail = signal<BilanStructureView | null>(null);
  readonly ouverte = signal<string | null>(null);

  readonly structuresAffichees = computed<BilanLigneStructureView[]>(() => {
    const t = this.filtreType();
    return (this.bilan()?.structures ?? []).filter((s) => !t || s.typeStructure === t);
  });

  readonly totalAffiche = computed<ChiffresBilanView | null>(() => {
    const b = this.bilan();
    if (!b) return null;
    const t = this.filtreType();
    return t ? (b.parType.find((p) => p.typeStructure === t) ?? null) : b.total;
  });

  readonly colonnesListe: ColonneExport<BilanLigneStructureView>[] = [
    { titre: 'EXPORT.COL.STRUCTURE', valeur: (s) => s.nomStructure },
    { titre: 'EXPORT.COL.TYPE', valeur: (s) => this.i18n.t('ADMIN.STRUCTURES.TYPE_' + s.typeStructure) },
    { titre: 'EXPORT.COL.NOMBRE_PAIEMENTS', valeur: (s) => s.paiements, nombre: true },
    { titre: 'EXPORT.COL.ENCAISSE_GNF', valeur: (s) => s.encaisseGnf, nombre: true },
    { titre: 'EXPORT.COL.REMBOURSE_GNF', valeur: (s) => s.rembourseGnf, nombre: true },
    { titre: 'EXPORT.COL.COMMISSION_GNF', valeur: (s) => s.commissionGnf, nombre: true },
    { titre: 'EXPORT.COL.REGULARISATION_GNF', valeur: (s) => s.regularisationGnf, nombre: true },
    { titre: 'EXPORT.COL.A_REVERSER_GNF', valeur: (s) => s.aReverserGnf, nombre: true },
    { titre: 'EXPORT.COL.NUMERO_REVERSEMENT', valeur: (s) => this.i18n.t(s.compteRenseigne ? 'BILANS.NUMERO_OUI' : 'BILANS.SANS_NUMERO') },
  ];

  readonly colonnesMois: ColonneExport<BilanMoisView>[] = [
    { titre: 'EXPORT.COL.MOIS', valeur: (m) => m.mois },
    { titre: 'EXPORT.COL.NOMBRE_PAIEMENTS', valeur: (m) => m.paiements, nombre: true },
    { titre: 'EXPORT.COL.ENCAISSE_GNF', valeur: (m) => m.encaisseGnf, nombre: true },
    { titre: 'EXPORT.COL.REMBOURSE_GNF', valeur: (m) => m.rembourseGnf, nombre: true },
    { titre: 'EXPORT.COL.COMMISSION_GNF', valeur: (m) => m.commissionGnf, nombre: true },
    { titre: 'EXPORT.COL.REGULARISATION_GNF', valeur: (m) => m.regularisationGnf, nombre: true },
    { titre: 'EXPORT.COL.A_REVERSER_GNF', valeur: (m) => m.aReverserGnf, nombre: true },
  ];

  readonly colonnesJour: ColonneExport<JourReleveView>[] = [
    { titre: 'EXPORT.COL.JOUR', valeur: (j) => j.jour },
    { titre: 'EXPORT.COL.NOMBRE_PAIEMENTS', valeur: (j) => j.paiements, nombre: true },
    { titre: 'EXPORT.COL.ENCAISSE_GNF', valeur: (j) => j.encaisseGnf, nombre: true },
    { titre: 'EXPORT.COL.REMBOURSE_GNF', valeur: (j) => j.rembourseGnf, nombre: true },
    { titre: 'EXPORT.COL.COMMISSION_GNF', valeur: (j) => j.commissionGnf, nombre: true },
  ];

  constructor() {
    const annee = new Date().getUTCFullYear();
    this.annees = [annee, annee - 1, annee - 2, annee - 3];
  }

  ngOnInit(): void {
    this.charger();
  }

  choisirType(type: TypePeriodeBilan): void {
    this.changer({ type });
  }

  choisirAnnee(annee: number): void {
    this.changer({ annee: Number(annee) });
  }

  choisirMois(mois: number): void {
    this.changer({ mois: Number(mois) });
  }

  choisirTrimestre(trimestre: number): void {
    this.changer({ trimestre: Number(trimestre) });
  }

  filtrer(type: TypeStructure | null): void {
    this.filtreType.set(type);
    this.fermerDetail();
  }

  private changer(partiel: Partial<ChoixPeriode>): void {
    const avant = this.periode();
    this.choix.set({ ...this.choix(), ...partiel });
    if (this.periode() !== avant) this.charger();
  }

  charger(): void {
    this.chargement.set(true);
    this.erreur.set('');
    this.fermerDetail();
    this.argent.bilans(this.periode()).subscribe({
      next: (r) => {
        this.bilan.set(r.data ?? null);
        this.chargement.set(false);
      },
      error: (e) => {
        this.chargement.set(false);
        this.erreur.set(this.messageDe(e));
      },
    });
  }

  ouvrir(s: BilanLigneStructureView): void {
    this.ouverte.set(s.idStructure);
    this.detail.set(null);
    this.argent.bilanStructure(s.idStructure, this.periode()).subscribe({
      next: (r) => { if (this.ouverte() === s.idStructure) this.detail.set(r.data ?? null); },
      error: (e) => this.erreur.set(this.messageDe(e)),
    });
  }

  fermerDetail(): void {
    this.ouverte.set(null);
    this.detail.set(null);
  }

  libelleSource(s: BilanSourceView): string {
    return this.i18n.t('BILANS.SOURCE_' + s.source);
  }

  private messageDe(err: unknown): string {
    const e = err as { error?: { error?: string; message?: string } };
    return e?.error?.error ?? e?.error?.message ?? this.i18n.t('BILANS.CHARGEMENT_ERR');
  }
}
