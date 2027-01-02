// features/hopital/teleconsultations — l'onglet « Téléconsultations » de
// l'accueil (lot T2, 2026-12-11).
//
// L'accueil ou le responsable de la clinique accepte une demande en ligne en
// choisissant le médecin et l'heure, ou la refuse avec un motif (montré au
// patient dans son espace). Jamais le médecin seul. En dessous, les séances à
// venir, avec leur paiement : le patient paie en ligne avant l'heure.
// Lot T4 : les séances interrompues y sont reprogrammées sans nouvelle facture.
// Lot T6 : l'accueil annule une séance avec un motif de la liste ; il
// reprogramme aussi une autre heure demandée par le patient, ou un report
// choisi après une annulation de la clinique. Il voit l'état du
// remboursement, que fait l'administration de la plateforme.
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import {
  MOTIFS_ANNULATION_SEANCE,
  type DemandeRendezVousView, type MotifAnnulationSeance, type SeanceAccueilView, type SeanceTeleconsultationView,
} from '@baobaoheath/shared-types';

import { HopitalService, MedecinRefView } from '../../../core/services/hopital.service';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { ListeRechercheComponent, OptionListe } from '../../../shared/components/liste-recherche/liste-recherche.component';
import { libelleSpecialite } from '../../../shared/utils/metiers-personnel';
import { SocketService } from '../../../core/services/socket.service';
import { suivreRendezVousEnDirect } from '../../../shared/utils/rendez-vous-en-direct';

/** Le motif de refus le plus court accepté par l'API. */
export const MOTIF_REFUS_MIN = 5;

/** La valeur d'un champ « date et heure » en heure locale, ou null. */
export function versIso(valeur: string | null | undefined): string | null {
  if (!valeur) return null;
  const d = new Date(valeur);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Lot T6 : pourquoi l'accueil reprogramme cette séance, ou null. Toujours sans
 * nouvelle facture.
 */
export function raisonAReprogrammer(s: SeanceTeleconsultationView): 'INTERROMPUE' | 'AUTRE_HEURE' | 'REPORT_CHOISI' | 'SECONDE_CHANCE' | null {
  if (s.statut === 'INTERROMPU') return 'INTERROMPUE';
  // Seconde chance : absent a une seance payee, le patient a donne ses disponibilites.
  const c = s.secondeChance;
  if (s.statut === 'ABSENT' && c?.demandeeLe && !c.utiliseeLe && !c.expireeLe) return 'SECONDE_CHANCE';
  if (s.statut === 'PLANIFIE' && s.autreHeureDemandeeLe) return 'AUTRE_HEURE';
  if (s.statut === 'ANNULE' && s.origineAnnulation === 'CLINIQUE' && s.choixPatient === 'REPROGRAMMATION') return 'REPORT_CHOISI';
  return null;
}

/** Lot T6 : une séance pas encore commencée s'annule. */
export function annulable(s: SeanceTeleconsultationView): boolean {
  return (s.statut === 'PLANIFIE' || s.statut === 'PRESENT') && !s.seanceDebutLe;
}

@Component({
  selector: 'app-hopital-teleconsultations',
  standalone: true,
  imports: [ListeRechercheComponent, DatePipe, DecimalPipe, FormsModule, MatButtonModule, TranslatePipe],
  templateUrl: './teleconsultations.component.html',
  styleUrl: './teleconsultations.component.scss',
})
export class TeleconsultationsComponent implements OnInit {
  private hopital = inject(HopitalService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);
  private socket = inject(SocketService);
  private destroyRef = inject(DestroyRef);

  demandes = signal<DemandeRendezVousView[]>([]);
  seances = signal<SeanceAccueilView[]>([]);
  medecins = signal<MedecinRefView[]>([]);
  isLoading = signal(true);
  enCours = signal<string | null>(null);
  /** La demande dont on écrit le motif de refus. */
  refusOuvert = signal<string | null>(null);

  /** Le médecin, l'heure et le motif de refus de chaque demande. */
  choix: Record<string, string> = {};
  heures: Record<string, string> = {};
  motifs: Record<string, string> = {};
  /**
   * 2026-12-26 : le prix vu par le patient est fige ; l'accueil peut le
   * baisser (jamais l'augmenter), avec un motif note au journal.
   */
  baisseOuverte = signal<string | null>(null);
  prixBaisses: Record<string, number | null> = {};
  motifsPrix: Record<string, string> = {};
  /** Lot T4 : la nouvelle heure d'une séance interrompue. */
  nouvellesHeures: Record<string, string> = {};
  /** Lot T6 : la séance qu'on annule, et le motif choisi dans la liste. */
  annulationOuverte = signal<string | null>(null);
  motifsAnnulation: Record<string, MotifAnnulationSeance | null> = {};
  readonly motifsListe = MOTIFS_ANNULATION_SEANCE;
  readonly raisonAReprogrammer = raisonAReprogrammer;
  readonly annulable = annulable;

  readonly optionsMedecins = computed<OptionListe[]>(() =>
    this.medecins().map((m) => ({ valeur: m.id, libelle: `Dr ${m.prenom} ${m.nom}`, detail: libelleSpecialite((cle) => this.i18n.t(cle), m.specialite) })));

  ngOnInit() {
    this.charger();
    // Lot T3 : un patient entre dans la salle, la liste bouge d'elle-meme ;
    // rechargement de secours si le temps reel est coupe.
    suivreRendezVousEnDirect(this.socket, this.destroyRef, () => this.chargerSeances());
    this.hopital.listerMedecins().subscribe({ next: (r) => this.medecins.set(r.data ?? []) });
  }

  charger() {
    this.isLoading.set(true);
    this.hopital.demandesEnLigne().subscribe({
      next: (r) => { this.demandes.set(r.data ?? []); this.isLoading.set(false); },
      error: () => { this.isLoading.set(false); this.erreur(null, 'HOPITAL.TELE.ERR_LOAD'); },
    });
    this.chargerSeances();
  }

  chargerSeances() {
    this.hopital.seancesEnLigne().subscribe({
      next: (r) => this.seances.set(r.data ?? []),
      error: () => this.seances.set([]),
    });
  }

  /** Lot T3 : confirmer la présence notée au clic du patient. */
  confirmer(s: SeanceAccueilView) {
    if (this.enCours()) return;
    this.enCours.set(s.idRendezVous);
    this.hopital.confirmerPresenceEnLigne(s.idRendezVous).subscribe({
      next: () => { this.enCours.set(null); this.toastr.success(this.i18n.t('HOPITAL.TELE.OK_CONFIRMEE'), this.i18n.t('COMMON.SUCCESS')); this.chargerSeances(); },
      error: (err) => { this.enCours.set(null); this.erreur(err, 'HOPITAL.TELE.ERR_CONFIRMER'); this.chargerSeances(); },
    });
  }

  /** Lot T3 : corriger une présence (« pas arrivé ») : la séance sort de la file du médecin. */
  corriger(s: SeanceAccueilView) {
    if (this.enCours()) return;
    this.enCours.set(s.idRendezVous);
    this.hopital.corrigerPresenceEnLigne(s.idRendezVous).subscribe({
      next: () => { this.enCours.set(null); this.toastr.success(this.i18n.t('HOPITAL.TELE.OK_CORRIGEE'), this.i18n.t('COMMON.SUCCESS')); this.chargerSeances(); },
      error: (err) => { this.enCours.set(null); this.erreur(err, 'HOPITAL.TELE.ERR_CORRIGER'); this.chargerSeances(); },
    });
  }

  /**
   * Lot T4 : une séance interrompue (vidéo demandée par le médecin, coupure,
   * ou pas faite à temps) est reprogrammée sur le même rendez-vous et la même
   * facture : aucun nouveau paiement.
   */
  peutReprogrammer(s: SeanceAccueilView): boolean {
    return raisonAReprogrammer(s) !== null && !this.enCours() && versIso(this.nouvellesHeures[s.idRendezVous]) !== null;
  }

  /** Seconde chance : le jour d'un creneau du patient, pour la date. */
  jourCreneau(date: string): Date {
    return new Date(`${date}T12:00:00Z`);
  }

  reprogrammer(s: SeanceAccueilView) {
    const prevuLe = versIso(this.nouvellesHeures[s.idRendezVous]);
    if (!this.peutReprogrammer(s) || !prevuLe) return;
    this.enCours.set(s.idRendezVous);
    this.hopital.reprogrammerSeanceEnLigne(s.idRendezVous, { prevuLe }).subscribe({
      next: () => {
        this.enCours.set(null);
        delete this.nouvellesHeures[s.idRendezVous];
        this.toastr.success(this.i18n.t('HOPITAL.TELE.OK_REPROGRAMMEE'), this.i18n.t('COMMON.SUCCESS'));
        this.chargerSeances();
      },
      error: (err) => { this.enCours.set(null); this.erreur(err, 'HOPITAL.TELE.ERR_REPROGRAMMER'); this.chargerSeances(); },
    });
  }

  ouvrirAnnulation(s: SeanceAccueilView) {
    this.annulationOuverte.set(this.annulationOuverte() === s.idRendezVous ? null : s.idRendezVous);
  }

  /** Lot T6 : annuler avec un motif de la liste ; si le patient avait payé, il choisira. */
  annuler(s: SeanceAccueilView) {
    const motif = this.motifsAnnulation[s.idRendezVous];
    if (this.enCours() || !motif || !annulable(s)) return;
    this.enCours.set(s.idRendezVous);
    this.hopital.annulerSeanceEnLigne(s.idRendezVous, { motif }).subscribe({
      next: (r) => {
        this.enCours.set(null);
        this.annulationOuverte.set(null);
        delete this.motifsAnnulation[s.idRendezVous];
        if (r.data) this.seances.set(r.data);
        this.toastr.success(this.i18n.t('HOPITAL.TELE.OK_ANNULEE'), this.i18n.t('COMMON.SUCCESS'));
      },
      error: (err) => { this.enCours.set(null); this.erreur(err, 'HOPITAL.TELE.ERR_ANNULER'); this.chargerSeances(); },
    });
  }

  peutAccepter(d: DemandeRendezVousView): boolean {
    return !this.enCours() && !!this.choix[d.id] && versIso(this.heures[d.id]) !== null && this.baisseValide(d);
  }

  basculerBaisse(d: DemandeRendezVousView): void {
    const ouvre = this.baisseOuverte() !== d.id;
    this.baisseOuverte.set(ouvre ? d.id : null);
    if (!ouvre) { delete this.prixBaisses[d.id]; delete this.motifsPrix[d.id]; }
  }

  /** Fermée : rien à vérifier. Ouverte : un prix plus bas que celui vu, et un motif. */
  baisseValide(d: DemandeRendezVousView): boolean {
    if (this.baisseOuverte() !== d.id) return true;
    const vu = d.consultationEnLigne?.prixGnf;
    const p = this.prixBaisses[d.id];
    return vu !== undefined && p !== null && p !== undefined && Number.isInteger(p) && p >= 1 && p < vu
      && (this.motifsPrix[d.id] ?? '').trim().length >= 3;
  }

  accepter(d: DemandeRendezVousView) {
    const prevuLe = versIso(this.heures[d.id]);
    const idMedecin = this.choix[d.id];
    if (!this.peutAccepter(d) || !prevuLe || !idMedecin) return;
    this.enCours.set(d.id);
    const baisse = this.baisseOuverte() === d.id
      ? { prixGnf: this.prixBaisses[d.id]!, motifPrix: (this.motifsPrix[d.id] ?? '').trim() }
      : {};
    this.hopital.accepterEnLigne(d.id, { idMedecin, prevuLe, ...baisse }).subscribe({
      next: () => {
        this.enCours.set(null);
        if (this.baisseOuverte() === d.id) this.baisseOuverte.set(null);
        this.toastr.success(this.i18n.t('HOPITAL.TELE.OK_ACCEPTEE', { patient: `${d.patient.prenom} ${d.patient.nom}` }), this.i18n.t('COMMON.SUCCESS'));
        this.charger();
      },
      error: (err) => { this.enCours.set(null); this.erreur(err, 'HOPITAL.TELE.ERR_ACCEPTER'); this.charger(); },
    });
  }

  ouvrirRefus(d: DemandeRendezVousView) {
    this.refusOuvert.set(this.refusOuvert() === d.id ? null : d.id);
  }

  motifValide(d: DemandeRendezVousView): boolean {
    return (this.motifs[d.id] ?? '').trim().length >= MOTIF_REFUS_MIN;
  }

  refuser(d: DemandeRendezVousView) {
    if (this.enCours() || !this.motifValide(d)) return;
    this.enCours.set(d.id);
    this.hopital.refuserEnLigne(d.id, this.motifs[d.id]!.trim()).subscribe({
      next: () => {
        this.enCours.set(null);
        this.refusOuvert.set(null);
        this.toastr.success(this.i18n.t('HOPITAL.TELE.OK_REFUSEE'), this.i18n.t('COMMON.SUCCESS'));
        this.demandes.update((l) => l.filter((x) => x.id !== d.id));
      },
      error: (err) => { this.enCours.set(null); this.erreur(err, 'HOPITAL.TELE.ERR_REFUSER'); this.charger(); },
    });
  }

  private erreur(err: unknown, cle: string) {
    const e = err as { status?: number; error?: { error?: string } } | null;
    this.toastr.error(
      e?.status === 0 ? this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE') : e?.error?.error ?? this.i18n.t(cle),
      this.i18n.t('COMMON.ERROR_TITLE'),
    );
  }

  nomMedecin(m: { prenom: string; nom: string; role?: string }): string {
    return m.role === 'SAGE_FEMME' ? `${m.prenom} ${m.nom}` : `Dr ${m.prenom} ${m.nom}`;
  }
}
