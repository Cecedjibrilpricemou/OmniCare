// shared/components/plan-soins — le plan de soins d'un patient hospitalise
// (les cliniques, lot 8a, 2026-12-06).
//
// Le medecin ou la sage-femme ecrit le plan : medicaments (dose, voie,
// heures), soins, consignes ; il arrete une ligne avec un motif, il ne
// l'efface jamais. L'infirmier (et tout soignant) note chaque creneau fait, ou
// pas fait avec un motif ; une prise « si besoin » se note a la demande.
// Seuls les soignants ouvrent cette page : c'est du dossier medical.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';
import { ToastrService } from 'ngx-toastr';
import {
  HEURES_PLAN,
  VOIES_ADMINISTRATION,
  type AjouterLignePlanDto,
  type ApiResponse,
  type CreneauSoinView,
  type HorodatageApi,
  type LignePlanSoinsView,
  type MedicamentView,
  type PlanSoinsView,
  type TypeLignePlan,
  type VoieAdministration,
} from '@baobaoheath/shared-types';

import { ApiService } from '../../../core/services/api.service';
import { HospitalisationService } from '../../../core/services/hospitalisation.service';
import { I18nService } from '../../services/i18n.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { RelevePatientComponent } from '../releve/releve-patient.component';
import { DocumentsMedicauxComponent } from '../documents-medicaux/documents-medicaux.component';

/** L'heure prevue telle que le serveur l'attend : texte ISO. */
function iso(h: HorodatageApi): string {
  return typeof h === 'string' ? h : h.toISOString();
}

@Component({
  selector: 'app-plan-soins',
  standalone: true,
  imports: [DatePipe, DocumentsMedicauxComponent, FormsModule, MatButtonModule, NgTemplateOutlet, RelevePatientComponent, RouterLink, TranslatePipe],
  templateUrl: './plan-soins.component.html',
  styleUrl: './plan-soins.component.scss',
})
export class PlanSoinsComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(ApiService);
  private readonly hospi = inject(HospitalisationService);
  private readonly toastr = inject(ToastrService);
  private readonly i18n = inject(I18nService);

  readonly heuresProposees = HEURES_PLAN;
  readonly voies = VOIES_ADMINISTRATION;
  readonly plan = signal<PlanSoinsView | null>(null);
  readonly chargement = signal(true);
  readonly enCours = signal(false);

  readonly actives = computed(() => (this.plan()?.lignes ?? []).filter((l) => l.active && l.type !== 'CONSIGNE'));
  readonly consignes = computed(() => (this.plan()?.lignes ?? []).filter((l) => l.active && l.type === 'CONSIGNE'));
  readonly terminees = computed(() => (this.plan()?.lignes ?? []).filter((l) => !l.active));
  readonly voirTerminees = signal(false);

  // ── La prescription ───────────────────────────────────────────────
  readonly formulaire = signal(false);
  readonly type = signal<TypeLignePlan>('MEDICAMENT');
  readonly medicaments = signal<MedicamentView[]>([]);
  readonly recherche = signal('');
  readonly idMedicament = signal('');
  readonly libelle = signal('');
  readonly dose = signal('');
  readonly voie = signal<VoieAdministration | ''>('');
  readonly heures = signal<number[]>([]);
  readonly siBesoin = signal(false);
  readonly maxParJour = signal<number | null>(3);
  readonly dureeJours = signal<number | null>(null);
  /** Lot 9b : unites du stock par prise, et medicament apporte par le patient. */
  readonly quantiteParPrise = signal<number | null>(1);
  readonly apporteParPatient = signal(false);

  readonly medicamentsFiltres = computed(() => {
    const q = this.recherche().trim().toLocaleLowerCase('fr');
    const liste = this.medicaments();
    return (q.length < 2 ? liste : liste.filter((m) => `${m.libelle} ${m.dci ?? ''}`.toLocaleLowerCase('fr').includes(q))).slice(0, 50);
  });

  readonly peutAjouter = computed(() => {
    if (this.enCours()) return false;
    const t = this.type();
    if (t === 'CONSIGNE') return this.libelle().trim().length >= 3;
    if (t === 'MEDICAMENT' && (!this.idMedicament() || !this.dose().trim() || !this.voie())) return false;
    if (t === 'MEDICAMENT') { const q = this.quantiteParPrise(); if (q === null || !Number.isInteger(q) || q < 1 || q > 100) return false; }
    if (t === 'SOIN' && this.libelle().trim().length < 3) return false;
    if (this.siBesoin()) { const m = this.maxParJour(); return m !== null && Number.isInteger(m) && m >= 1 && m <= 24; }
    return this.heures().length > 0;
  });

  // ── Arreter, noter ────────────────────────────────────────────────
  readonly aArreter = signal<string | null>(null);
  readonly motifArret = signal('');
  /** Le creneau « pas fait » en cours de saisie : ligne + heure. */
  readonly nonFait = signal<{ idLigne: string; prevueLe: HorodatageApi } | null>(null);
  readonly motifNonFait = signal('');

  /** La liste des hospitalisations de l'espace ouvert : infirmier ou medecin. */
  get lienRetour(): string {
    return this.router.url.split('?')[0].replace(/\/[^/]+\/plan$/, '');
  }

  get idSejour(): string {
    return this.route.snapshot.paramMap.get('id') ?? '';
  }

  ngOnInit(): void {
    this.charger();
  }

  charger(): void {
    this.hospi.plan(this.idSejour).subscribe({
      next: (r) => {
        this.plan.set(r.data ?? null);
        this.chargement.set(false);
        if (r.data?.peutPrescrire && this.medicaments().length === 0) this.chargerMedicaments();
      },
      error: (e) => { this.chargement.set(false); this.erreur(e); },
    });
  }

  private chargerMedicaments(): void {
    this.api.get<ApiResponse<MedicamentView[]>>('/medicaments').subscribe({
      next: (r) => this.medicaments.set((r.data ?? []).filter((m) => m.categorie === 'MEDICAMENT')),
      error: () => this.medicaments.set([]),
    });
  }

  libelleVoie(v: string | null): string {
    return v ? this.i18n.t(`PLAN_SOINS.VOIE_${v}`) : '';
  }

  /** « 8 h · 20 h », ou « si besoin, 3 fois par jour au plus ». */
  rythme(l: LignePlanSoinsView): string {
    if (l.siBesoin) return this.i18n.t('PLAN_SOINS.SI_BESOIN_MAX', { max: String(l.maxParJour ?? 0) });
    return l.heures.map((h) => `${h} h`).join(' · ');
  }

  // ── La prescription ───────────────────────────────────────────────
  ouvrirFormulaire(t: TypeLignePlan): void {
    this.type.set(t);
    this.formulaire.set(true);
    this.idMedicament.set('');
    this.recherche.set('');
    this.libelle.set('');
    this.dose.set('');
    this.voie.set(t === 'MEDICAMENT' ? 'ORALE' : '');
    this.heures.set([]);
    this.siBesoin.set(false);
    this.maxParJour.set(3);
    this.dureeJours.set(null);
    this.quantiteParPrise.set(1);
    this.apporteParPatient.set(false);
  }

  basculerHeure(h: number, coche: boolean): void {
    this.heures.update((l) => (coche ? [...new Set([...l, h])].sort((a, b) => a - b) : l.filter((x) => x !== h)));
  }

  ajouter(): void {
    if (!this.peutAjouter()) return;
    const t = this.type();
    const dto: AjouterLignePlanDto = { type: t };
    if (t === 'MEDICAMENT') {
      dto.idMedicament = this.idMedicament();
      dto.dose = this.dose().trim();
      dto.voie = this.voie() as VoieAdministration;
      dto.quantiteParPrise = this.quantiteParPrise()!;
      if (this.apporteParPatient()) dto.apporteParPatient = true;
    } else {
      dto.libelle = this.libelle().trim();
    }
    if (t !== 'CONSIGNE') {
      if (this.siBesoin()) { dto.siBesoin = true; dto.maxParJour = this.maxParJour()!; } else { dto.heures = this.heures(); }
      const d = this.dureeJours();
      if (d !== null && Number.isInteger(d) && d > 0) dto.dureeJours = d;
    }
    this.envoyer(this.hospi.ajouterLigne(this.idSejour, dto), 'PLAN_SOINS.AJOUTEE', () => this.formulaire.set(false));
  }

  arreter(l: LignePlanSoinsView): void {
    const motif = this.motifArret().trim();
    if (motif.length < 3 || this.enCours()) return;
    this.envoyer(this.hospi.arreterLigne(l.id, { motif }), 'PLAN_SOINS.ARRETEE', () => { this.aArreter.set(null); this.motifArret.set(''); });
  }

  // ── Noter ─────────────────────────────────────────────────────────
  /** Un creneau se note dans l'heure qui l'entoure, ou en retard. */
  aNoter(c: CreneauSoinView): boolean {
    return c.etat === 'A_FAIRE' || c.etat === 'EN_RETARD';
  }

  fait(l: LignePlanSoinsView, c: CreneauSoinView): void {
    if (this.enCours()) return;
    this.envoyer(this.hospi.administrer(l.id, { prevueLe: iso(c.prevueLe), statut: 'FAIT' }), 'PLAN_SOINS.NOTE', () => undefined);
  }

  pasFait(l: LignePlanSoinsView): void {
    const n = this.nonFait();
    const motif = this.motifNonFait().trim();
    if (!n || n.idLigne !== l.id || motif.length < 3 || this.enCours()) return;
    this.envoyer(this.hospi.administrer(l.id, { prevueLe: iso(n.prevueLe), statut: 'NON_FAIT', motif }), 'PLAN_SOINS.NOTE', () => { this.nonFait.set(null); this.motifNonFait.set(''); });
  }

  donner(l: LignePlanSoinsView): void {
    if (this.enCours() || l.prisesDuJour >= (l.maxParJour ?? 0)) return;
    this.envoyer(this.hospi.administrer(l.id, { statut: 'FAIT' }), 'PLAN_SOINS.NOTE', () => undefined);
  }

  private envoyer(requete: Observable<ApiResponse<PlanSoinsView>>, message: string, apres: () => void): void {
    this.enCours.set(true);
    requete.subscribe({
      next: (r) => {
        this.enCours.set(false);
        if (r.data) this.plan.set(r.data);
        apres();
        this.toastr.success(this.i18n.t(message));
      },
      error: (e) => { this.enCours.set(false); this.erreur(e); },
    });
  }

  private erreur(e: unknown): void {
    const r = e as { error?: { error?: string } };
    this.toastr.error(r?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
  }
}
