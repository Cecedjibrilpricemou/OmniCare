// features/patient/rendez-vous — demander un rendez-vous depuis chez soi.
//
// Addendum du 2026-09-28, point 6. Le patient n'ouvre pas un dossier : il
// demande. C'est le médecin qui répond en fixant l'heure, et c'est à ce
// moment-là seulement qu'une visite existe.
//
// Lot T1 (2026-12-11) : le patient choisit « Au cabinet » ou « En ligne ».
// En ligne, la demande passe par des étapes :
//   urgence -> questions -> test de l'appareil -> conseil -> conditions.
// Un signe d'urgence arrête tout, sur cet écran : rien n'est envoyé. Les
// questions et le test conseillent le cabinet, ils n'interdisent rien.
import { Component, DestroyRef, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ToastrService } from 'ngx-toastr';
import {
  APPAREILS_TELECONSULTATION, CONNEXIONS_TELECONSULTATION, REPONSES_PEUT_MONTRER, SIGNES_URGENCE, limiteChoixApresAnnulation, raisonsConseilCabinet,
} from '@baobaoheath/shared-types';
import type {
  AppareilTeleconsultation, ConnexionTeleconsultation, CreerDemandeRendezVousDto, DemandeRendezVousView, ModeConsultation,
  ChoixApresAnnulation, DeclarationsPatientSeance, PeutMontrer, PreparationTeleconsultationDto, ResultatTestAppareil, SeanceTeleconsultationView, StatutDemandeRendezVous,
  StructurePubliqueView, TeleconsultationInfoView,
} from '@baobaoheath/shared-types';
import { AdminService } from '../../../core/services/admin.service';

import { PatientService } from '../../../core/services/patient.service';
import { ColonneExport, ExportListeComponent } from '../../../shared/components/export-liste/export-liste.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { DicteeComponent } from '../../../shared/components/dictee/dictee.component';
import { ListeRechercheComponent, OptionListe } from '../../../shared/components/liste-recherche/liste-recherche.component';
import { NomPraticienPipe, nomPraticien } from '../../../shared/pipes/nom-praticien.pipe';
import { TestAppareilComponent } from '../../../shared/components/test-appareil/test-appareil.component';
import { SocketService } from '../../../core/services/socket.service';
import { AppelService } from '../../../shared/services/appel.service';
import { SECOURS_MS, suivreRendezVousEnDirect } from '../../../shared/utils/rendez-vous-en-direct';
import { SecondeChanceComponent } from './seconde-chance/seconde-chance.component';

/**
 * Lot T3 : ou en est la salle d'attente d'une seance, vue du patient.
 * - BIENTOT : la salle n'ouvre qu'a H-5 ;
 * - A_PAYER : la salle reste fermee tant que la seance n'est pas payee ;
 * - OUVERTE : il peut entrer ; SORTI : il en est sorti et peut revenir ;
 * - DEDANS : il y est ; FERMEE : la fenetre est passee ; AUCUN : seance close.
 * Lot T4 :
 * - EN_CONSULTATION : l'appel a abouti ; si il coupe, le patient peut
 *   rappeler le medecin jusqu'a la fin prevue + 10 min ;
 * - TERMINEE : le resume, sans contenu medical (date, duree, medecin) ;
 * - INTERROMPUE : la clinique propose une nouvelle heure, sans nouveau paiement.
 * Lot T6 :
 * - ANNULEE : par le patient ou par la clinique (le patient choisit alors) ;
 * - ABSENT : pas entre dans la salle a H+15.
 */
export type EtatSalle =
  | 'BIENTOT' | 'A_PAYER' | 'OUVERTE' | 'SORTI' | 'DEDANS' | 'FERMEE' | 'AUCUN'
  | 'EN_CONSULTATION' | 'TERMINEE' | 'INTERROMPUE' | 'ANNULEE' | 'ABSENT';

export function etatSalle(s: SeanceTeleconsultationView, maintenant: number): EtatSalle {
  if (s.statut === 'TERMINE' && s.seanceDebutLe) return 'TERMINEE';
  if (s.statut === 'INTERROMPU') return 'INTERROMPUE';
  if (s.statut === 'ANNULE') return 'ANNULEE';
  if (s.statut === 'ABSENT') return 'ABSENT';
  if (s.statut === 'EN_CONSULTATION') return 'EN_CONSULTATION';
  if (!['PLANIFIE', 'PRESENT'].includes(s.statut)) return 'AUCUN';
  if (s.dansLaSalle) return 'DEDANS';
  if (maintenant < new Date(s.salleOuvreLe).getTime()) return 'BIENTOT';
  if (maintenant > new Date(s.salleFermeLe).getTime()) return 'FERMEE';
  if (!s.payee) return 'A_PAYER';
  return s.entreSalleLe ? 'SORTI' : 'OUVERTE';
}

/** Lot T6 : la séance n'a pas commencé et l'heure n'est pas passée : elle s'annule. */
export function peutAnnulerSeance(s: SeanceTeleconsultationView, maintenant: number): boolean {
  return (s.statut === 'PLANIFIE' || s.statut === 'PRESENT') && !s.seanceDebutLe && maintenant < new Date(s.prevuLe).getTime();
}

/** Lot T6 : avant la limite de la clinique, l'annulation est sans frais. */
export function dansLeDelai(s: SeanceTeleconsultationView, maintenant: number): boolean {
  return maintenant <= new Date(s.limiteAnnulationLe).getTime();
}

/** Lot T6 : avant la limite, le patient demande une autre heure (une fois). */
export function peutDemanderAutreHeure(s: SeanceTeleconsultationView, maintenant: number): boolean {
  return s.statut === 'PLANIFIE' && !s.autreHeureDemandeeLe && dansLeDelai(s, maintenant);
}

/**
 * Lot T6 : le médecin a du retard. Le patient est dans la salle, l'heure est
 * passée et l'appel n'est pas venu. La règle du lot T4 tient : le médecin
 * peut appeler jusqu'à la fin prévue + 10 min, puis la séance est interrompue.
 */
export function medecinEnRetard(s: SeanceTeleconsultationView, maintenant: number): boolean {
  return s.statut === 'PRESENT' && !s.seanceDebutLe && maintenant > new Date(s.prevuLe).getTime();
}

/** Lot T6 : après une annulation par la clinique, le patient qui avait payé choisit. */
export function doitChoisir(s: SeanceTeleconsultationView): boolean {
  return s.statut === 'ANNULE' && s.origineAnnulation === 'CLINIQUE' && !s.choixPatient && s.payee;
}

/** Lot T6 : un paiement est arrivé quand la séance ne pouvait plus avoir lieu ; il est rendu en entier. */
export function aUnPaiementTardif(s: SeanceTeleconsultationView): boolean {
  return s.remboursements.some((r) => r.raison === 'PAIEMENT_TARDIF');
}

/** Lot T6 : sans choix avant cette date, le remboursement entier est fait automatiquement. */
export function limiteDuChoix(s: SeanceTeleconsultationView): string | null {
  return s.annuleeLe ? limiteChoixApresAnnulation(new Date(s.annuleeLe)).toISOString() : null;
}

/**
 * Lot T1 : les étapes d'une demande en ligne, après le formulaire. Lot T7 :
 * la dernière, le choix de la consultation, avec son prix.
 */
export type EtapeDemande = 'formulaire' | 'urgence' | 'urgence_stop' | 'questions' | 'test' | 'conseil' | 'consentement' | 'consultation';

@Component({
  selector: 'app-patient-rendez-vous',
  standalone: true,
  imports: [
    NomPraticienPipe, DicteeComponent, ListeRechercheComponent, DatePipe, DecimalPipe, FormsModule, MatButtonModule, TranslatePipe,
    ExportListeComponent, TestAppareilComponent, RouterLink, SecondeChanceComponent,
  ],
  templateUrl: './rendez-vous.component.html',
  styleUrl: './rendez-vous.component.scss',
})
export class RendezVousComponent implements OnInit {
  /**
   * Les etablissements, avec recherche (nom ou prefecture). Celui du dossier
   * vient en tete, marque « Mon etablissement ».
   */
  readonly optionsEtablissements = computed<OptionListe[]>(() => {
    const monId = this.etablissementDuDossier()?.id;
    const options = this.etablissements().map((e) => ({
      valeur: e.id,
      libelle: e.nom,
      detail: e.id === monId ? `${this.i18n.t('PATIENT.RDV.MON_ETABLISSEMENT')} · ${e.prefecture}` : e.prefecture,
    }));
    return [...options.filter((o) => o.valeur === monId), ...options.filter((o) => o.valeur !== monId)];
  });

  private patient = inject(PatientService);
  private structures = inject(AdminService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);
  private socket = inject(SocketService);
  private destroyRef = inject(DestroyRef);
  readonly appels = inject(AppelService);

  demandes = signal<DemandeRendezVousView[]>([]);

  // ── Lot T3 : la salle d'attente ────────────────────────────────────
  /** L'heure courante, pour la fenetre de la salle : elle avance toute seule. */
  readonly maintenant = signal(Date.now());
  /** Le test de l'appareil ouvert dans la salle. */
  readonly testDansLaSalle = signal(false);
  readonly salleEnCours = signal(false);
  etat(s: SeanceTeleconsultationView): EtatSalle {
    return etatSalle(s, this.maintenant());
  }

  // ── Lot T4 : la seance video ───────────────────────────────────────
  /** Ce que le patient declare lui-meme avant la seance (facultatif). */
  temperature: number | null = null;
  poidsKg: number | null = null;
  readonly constantesOuvertes = signal(false);

  /** On peut rappeler le medecin : seance commencee, avant la fin prevue + 10 min, pas d'appel en cours. */
  peutRappeler(s: SeanceTeleconsultationView): boolean {
    return s.statut === 'EN_CONSULTATION' && this.maintenant() <= new Date(s.relanceJusquA).getTime() && !this.appels.appel();
  }

  /** La duree de la seance terminee, en minutes. */
  /** Lot T6 : annuler, demander une autre heure, choisir après une annulation. */
  readonly annulationOuverte = signal<string | null>(null);
  peutAnnuler(s: SeanceTeleconsultationView): boolean { return peutAnnulerSeance(s, this.maintenant()); }
  sansFrais(s: SeanceTeleconsultationView): boolean { return dansLeDelai(s, this.maintenant()); }
  peutAutreHeure(s: SeanceTeleconsultationView): boolean { return peutDemanderAutreHeure(s, this.maintenant()); }
  enRetard(s: SeanceTeleconsultationView): boolean { return medecinEnRetard(s, this.maintenant()); }
  readonly doitChoisir = doitChoisir;
  readonly limiteDuChoix = limiteDuChoix;
  readonly aUnPaiementTardif = aUnPaiementTardif;

  ouvrirAnnulation(s: SeanceTeleconsultationView) {
    this.annulationOuverte.set(this.annulationOuverte() === s.idRendezVous ? null : s.idRendezVous);
  }

  annulerSeance(s: SeanceTeleconsultationView) {
    if (this.salleEnCours() || !this.peutAnnuler(s)) return;
    this.salleEnCours.set(true);
    this.patient.annulerSeance(s.idRendezVous).subscribe({
      next: () => {
        this.salleEnCours.set(false);
        this.annulationOuverte.set(null);
        this.toastr.success(this.i18n.t('PATIENT.RDV.ANNUL.OK_ANNULEE'), this.i18n.t('COMMON.SUCCESS'));
        this.charger(false);
      },
      error: (err) => { this.salleEnCours.set(false); this.erreur(err, 'PATIENT.RDV.ANNUL.ERR_ANNULER'); this.charger(false); },
    });
  }

  demanderAutreHeure(s: SeanceTeleconsultationView) {
    if (this.salleEnCours() || !this.peutAutreHeure(s)) return;
    this.salleEnCours.set(true);
    this.patient.demanderAutreHeure(s.idRendezVous).subscribe({
      next: () => {
        this.salleEnCours.set(false);
        this.toastr.success(this.i18n.t('PATIENT.RDV.ANNUL.OK_AUTRE_HEURE'), this.i18n.t('COMMON.SUCCESS'));
        this.charger(false);
      },
      error: (err) => { this.salleEnCours.set(false); this.erreur(err, 'PATIENT.RDV.ANNUL.ERR_AUTRE_HEURE'); this.charger(false); },
    });
  }

  choisir(s: SeanceTeleconsultationView, choix: ChoixApresAnnulation) {
    if (this.salleEnCours() || !doitChoisir(s)) return;
    this.salleEnCours.set(true);
    this.patient.choisirApresAnnulation(s.idRendezVous, choix).subscribe({
      next: () => {
        this.salleEnCours.set(false);
        this.toastr.success(this.i18n.t('PATIENT.RDV.ANNUL.OK_CHOIX'), this.i18n.t('COMMON.SUCCESS'));
        this.charger(false);
      },
      error: (err) => { this.salleEnCours.set(false); this.erreur(err, 'PATIENT.RDV.ANNUL.ERR_CHOIX'); this.charger(false); },
    });
  }

  dureeSeance(s: SeanceTeleconsultationView): number {
    if (!s.seanceDebutLe || !s.seanceFinLe) return 0;
    return Math.max(1, Math.round((new Date(s.seanceFinLe).getTime() - new Date(s.seanceDebutLe).getTime()) / 60_000));
  }

  rappelerMedecin(s: SeanceTeleconsultationView) {
    if (!this.peutRappeler(s)) return;
    void this.appels.appelerSeance(s.idRendezVous, { prenom: nomPraticien(s.medecin), nom: '', photoUrl: null }, true);
  }

  /** Lot T4 : les declarations ne viennent que dans les reponses faites au patient lui-meme. */
  ouvrirConstantes(s: SeanceTeleconsultationView & Partial<DeclarationsPatientSeance>) {
    this.temperature = s.temperatureDeclaree ?? null;
    this.poidsKg = s.poidsDeclareKg ?? null;
    this.constantesOuvertes.set(!this.constantesOuvertes());
  }

  envoyerConstantes(s: SeanceTeleconsultationView) {
    if (this.salleEnCours()) return;
    this.salleEnCours.set(true);
    const nombre = (v: number | null) => (v === null || (v as unknown) === '' || Number.isNaN(Number(v)) ? null : Number(v));
    this.patient.declarerConstantes(s.idRendezVous, { temperature: nombre(this.temperature), poidsKg: nombre(this.poidsKg) }).subscribe({
      next: () => {
        this.salleEnCours.set(false);
        this.constantesOuvertes.set(false);
        this.toastr.success(this.i18n.t('PATIENT.RDV.SEANCE.CONSTANTES_OK'));
        this.charger(false);
      },
      error: (err) => { this.salleEnCours.set(false); this.erreur(err, 'PATIENT.RDV.SEANCE.ERR_CONSTANTES'); },
    });
  }

  /** De quoi se presenter a l'accueil : l'etablissement, le medecin, le bureau. */
  readonly colonnes: ColonneExport<DemandeRendezVousView>[] = [
    { titre: 'EXPORT.COL.ETABLISSEMENT', valeur: (d) => d.structure.nom },
    { titre: 'EXPORT.COL.PREFECTURE', valeur: (d) => d.structure.prefecture },
    { titre: 'EXPORT.COL.MEDECIN', valeur: (d) => (d.medecin ? d.medecin.prenom + ' ' + d.medecin.nom : '') },
    { titre: 'EXPORT.COL.BUREAU', valeur: (d) => d.medecin?.bureau },
    { titre: 'EXPORT.COL.MOTIF', valeur: (d) => d.motif },
    { titre: 'EXPORT.COL.STATUT', valeur: (d) => d.statut },
    { titre: 'EXPORT.COL.DEMANDEE_LE', valeur: (d) => new Date(d.creeLe) },
    { titre: 'EXPORT.COL.EPISODE', valeur: (d) => d.numeroEpisode },
  ];
  isLoading = signal(true);
  enCours = signal(false);

  formulaireOuvert = signal(false);
  motif = '';

  /**
   * L'etablissement ou le patient veut etre vu. Le dossier peut en porter un
   * par defaut, mais pas toujours : sans ce choix, l'API refuse la demande et
   * l'ecran n'offrait aucun moyen de la completer.
   */
  etablissements = signal<StructurePubliqueView[]>([]);
  /** L'etablissement choisi ; celui du dossier par defaut. */
  readonly idStructure = signal('');

  // ── Lot T1 : la consultation en ligne ──────────────────────────────

  /** Ouverte ou non, le numero d'urgence, les conditions en vigueur. */
  readonly info = signal<TeleconsultationInfoView | null>(null);
  readonly mode = signal<ModeConsultation>('CABINET');
  readonly etape = signal<EtapeDemande>('formulaire');

  readonly signesUrgence = SIGNES_URGENCE;
  readonly appareils = APPAREILS_TELECONSULTATION;
  readonly connexions = CONNEXIONS_TELECONSULTATION;
  readonly reponsesMontrer = REPONSES_PEUT_MONTRER;

  readonly appareil = signal<AppareilTeleconsultation | null>(null);
  readonly connexion = signal<ConnexionTeleconsultation | null>(null);
  readonly endroitCalme = signal<boolean | null>(null);
  readonly peutMontrer = signal<PeutMontrer | null>(null);
  /** « Non fait » tant que le patient n'a pas lance le test. */
  readonly testAppareil = signal<ResultatTestAppareil>('NON_FAIT');
  readonly accepte = signal(false);
  /** Lot T7 : la consultation choisie, parmi celles de l'établissement. */
  readonly idActeEnLigne = signal<string | null>(null);

  /** Lot T7 : les consultations en ligne de l'établissement choisi, avec leur prix. */
  readonly consultationsDuLieu = computed(() => this.info()?.consultations?.[this.idStructure()] ?? []);

  /** L'administration l'a ouverte pour le pays, et un texte de conditions est publie. */
  readonly enLigneNationale = computed(() => {
    const i = this.info();
    return !!i && i.ouverte && !!i.texteConsentement;
  });

  /** Lot T2 : « En ligne » seulement si, en plus, l'etablissement choisi la propose. */
  readonly enLigneOuverte = computed(() =>
    this.enLigneNationale() && (this.info()?.etablissements ?? []).includes(this.idStructure()));

  /** Pourquoi « En ligne » est grise, ou ce qu'il offre. */
  readonly aideEnLigne = computed(() => {
    if (!this.enLigneNationale()) return 'PATIENT.RDV.TELE.MODE_EN_LIGNE_FERME';
    if (!this.enLigneOuverte()) return 'PATIENT.RDV.TELE.MODE_EN_LIGNE_PAS_ICI';
    return 'PATIENT.RDV.TELE.MODE_EN_LIGNE_AIDE';
  });

  /** Lot T2 : sans adresse e-mail, le patient est invite a en ajouter une pour les rappels. */
  readonly sansEmail = computed(() => this.info()?.aUnEmail === false);

  readonly preparation = computed<PreparationTeleconsultationDto | null>(() => {
    const appareil = this.appareil();
    const connexion = this.connexion();
    const endroitCalme = this.endroitCalme();
    const peutMontrer = this.peutMontrer();
    if (!appareil || !connexion || endroitCalme === null || !peutMontrer) return null;
    return { appareil, connexion, endroitCalme, peutMontrer, testAppareil: this.testAppareil() };
  });

  /** Les raisons de conseiller le cabinet : les memes que celles que le serveur enregistre. */
  readonly raisons = computed(() => {
    const p = this.preparation();
    return p ? raisonsConseilCabinet(p) : [];
  });

  /** L'etablissement du dossier, s'il existe et recoit encore des consultations. */
  private readonly idDuDossier = signal<string | null>(null);
  readonly etablissementDuDossier = computed(() =>
    this.etablissements().find((e) => e.id === this.idDuDossier()) ?? null);

  constructor() {
    // Le dossier et la liste arrivent chacun de leur cote : des que les deux
    // sont la, l'etablissement du dossier est propose d'office (sans ecraser
    // un choix deja fait).
    effect(() => {
      const defaut = this.etablissementDuDossier()?.id;
      if (defaut && !untracked(this.idStructure)) this.idStructure.set(defaut);
    });
    // Lot T2 : un etablissement qui ne propose pas la consultation en ligne
    // ramene au cabinet, tant que le patient est sur le formulaire.
    effect(() => {
      const ouverte = this.enLigneOuverte();
      if (!ouverte && untracked(this.mode) === 'EN_LIGNE' && untracked(this.etape) === 'formulaire') this.mode.set('CABINET');
    });
  }

  /**
   * Une seule demande en attente à la fois : l'API le refuse, autant ne pas
   * proposer un bouton qui échouera.
   */
  readonly enAttente = computed(() => this.demandes().find((d) => d.statut === 'EN_ATTENTE') ?? null);
  readonly historique = computed(() => this.demandes().filter((d) => d.statut !== 'EN_ATTENTE'));

  ngOnInit() {
    this.charger();
    // Lot T3 : la salle bouge en direct (presence confirmee, medecin qui
    // appelle) ; rechargement de secours si le temps reel est coupe.
    suivreRendezVousEnDirect(this.socket, this.destroyRef, () => this.charger(false));
    const minuterie = setInterval(() => this.maintenant.set(Date.now()), SECOURS_MS);
    this.destroyRef.onDestroy(() => clearInterval(minuterie));
    this.structures.getPublicStructures().subscribe({
      next: (r) => this.etablissements.set(r.data ?? []),
    });
    this.patient.getMe().subscribe({
      next: (r) => this.idDuDossier.set(r.data?.idStructurePreferee ?? null),
    });
    // Sans reponse, « En ligne » reste simplement ferme : le cabinet marche toujours.
    this.patient.infoTeleconsultation().subscribe({
      next: (r) => this.info.set(r.data ?? null),
      error: () => this.info.set(null),
    });
  }

  /** Le formulaire de base est-il rempli ? */
  formulaireValide(): boolean {
    return this.motif.trim().length >= 5 && !!this.idStructure();
  }

  choisirMode(m: ModeConsultation) {
    if (m === 'EN_LIGNE' && !this.enLigneOuverte()) return;
    this.mode.set(m);
  }

  /** En ligne : du formulaire aux etapes, en commencant par les signes d'urgence. */
  continuer() {
    if (!this.formulaireValide() || this.mode() !== 'EN_LIGNE') return;
    this.etape.set('urgence');
  }

  /** Un signe d'urgence : la demande s'arrete ici, rien n'est envoye. */
  signalerUrgence() {
    this.etape.set('urgence_stop');
  }

  aucunSigne() {
    this.etape.set('questions');
  }

  /** Apres le test (ou sans lui) : le conseil s'il y a lieu, sinon les conditions. */
  apresTest() {
    if (!this.preparation()) return;
    this.etape.set(this.raisons().length ? 'conseil' : 'consentement');
  }

  /** Le conseil est suivi : on garde le motif et l'etablissement, au cabinet. */
  passerAuCabinet() {
    this.reinitialiserEnLigne();
    this.mode.set('CABINET');
    this.etape.set('formulaire');
  }

  /** Lot T7 : après les conditions, le choix de la consultation. Une seule : déjà choisie. */
  allerAuChoix() {
    if (!this.accepte()) return;
    const offre = this.consultationsDuLieu();
    if (offre.length === 1) this.idActeEnLigne.set(offre[0]!.id);
    this.etape.set('consultation');
  }

  precedent() {
    const avant: Partial<Record<EtapeDemande, EtapeDemande>> = {
      urgence: 'formulaire', questions: 'urgence', test: 'questions',
      conseil: 'test', consentement: this.raisons().length ? 'conseil' : 'test',
      consultation: 'consentement',
    };
    this.etape.set(avant[this.etape()] ?? 'formulaire');
  }

  fermer() {
    this.formulaireOuvert.set(false);
    this.motif = '';
    this.idStructure.set(this.etablissementDuDossier()?.id ?? '');
    this.mode.set('CABINET');
    this.etape.set('formulaire');
    this.reinitialiserEnLigne();
  }

  private reinitialiserEnLigne() {
    this.appareil.set(null);
    this.connexion.set(null);
    this.endroitCalme.set(null);
    this.peutMontrer.set(null);
    this.testAppareil.set('NON_FAIT');
    this.accepte.set(false);
    this.idActeEnLigne.set(null);
  }

  /** Seconde chance : les disponibilites sont parties, la seance se recharge. */
  recharger() {
    this.charger(false);
  }

  private charger(avecChargement = true) {
    if (avecChargement) this.isLoading.set(true);
    this.patient.mesDemandesRendezVous().subscribe({
      next: (r) => {
        this.demandes.set(r.data ?? []);
        this.maintenant.set(Date.now());
        this.isLoading.set(false);
      },
      error: () => {
        this.isLoading.set(false);
        if (avecChargement) this.toastr.error(this.i18n.t('PATIENT.RDV.ERR_LOAD'), this.i18n.t('COMMON.ERROR_TITLE'));
      },
    });
  }

  /** Lot T3 : « Je suis dans la salle ». Le clic note la presence. */
  entrerDansLaSalle(s: SeanceTeleconsultationView) {
    if (this.salleEnCours()) return;
    this.salleEnCours.set(true);
    this.patient.entrerDansLaSalle(s.idRendezVous).subscribe({
      next: () => { this.salleEnCours.set(false); this.charger(false); },
      error: (err) => { this.salleEnCours.set(false); this.erreur(err, 'PATIENT.RDV.SALLE.ERR_ENTRER'); this.charger(false); },
    });
  }

  quitterLaSalle(s: SeanceTeleconsultationView) {
    if (this.salleEnCours()) return;
    this.salleEnCours.set(true);
    this.testDansLaSalle.set(false);
    this.patient.quitterLaSalle(s.idRendezVous).subscribe({
      next: () => { this.salleEnCours.set(false); this.charger(false); },
      error: (err) => { this.salleEnCours.set(false); this.erreur(err, 'PATIENT.RDV.SALLE.ERR_QUITTER'); },
    });
  }

  private erreur(err: unknown, cleParDefaut: string) {
    const e = err as { status?: number; error?: { error?: string } };
    this.toastr.error(
      e?.status === 0
        ? this.i18n.t('AUTH.LOGIN.ERR_SERVEUR_INJOIGNABLE')
        : e?.error?.error ?? this.i18n.t(cleParDefaut),
      this.i18n.t('COMMON.ERROR_TITLE')
    );
  }

  envoyer() {
    const motif = this.motif.trim();
    const idStructure = this.idStructure();
    // L'etablissement est toujours envoye : le patient voit ou part sa demande.
    if (this.enCours() || motif.length < 5 || !idStructure) return;

    let dto: CreerDemandeRendezVousDto = { motif, idStructure };
    if (this.mode() === 'EN_LIGNE') {
      const preparation = this.preparation();
      const idTexteConsentement = this.info()?.texteConsentement?.id;
      const idActeEnLigne = this.idActeEnLigne();
      if (!preparation || !idTexteConsentement || !this.accepte() || !idActeEnLigne) return;
      dto = { ...dto, mode: 'EN_LIGNE', preparation, idTexteConsentement, aucunSigneUrgence: true, idActeEnLigne };
    }
    this.enCours.set(true);

    this.patient.creerDemandeRendezVous(dto).subscribe({
      next: () => {
        this.enCours.set(false);
        this.fermer();
        this.toastr.success(this.i18n.t('PATIENT.RDV.OK'), this.i18n.t('COMMON.SUCCESS'));
        this.charger();
      },
      error: (err) => {
        this.enCours.set(false);
        this.erreur(err, 'PATIENT.RDV.ERR_ENVOI');
        // Les conditions ont pu changer pendant la demande : on recharge le
        // texte, et le patient le relit avant de renvoyer.
        if (this.mode() === 'EN_LIGNE' && (err as { status?: number })?.status === 409) {
          this.accepte.set(false);
          this.etape.set('consentement');
          this.patient.infoTeleconsultation().subscribe({ next: (r) => this.info.set(r.data ?? null) });
        } else if (this.mode() === 'EN_LIGNE' && (err as { status?: number })?.status === 400) {
          // Lot T7 : la clinique a pu retirer ou changer une consultation : la
          // liste est relue, et un choix qui n'y est plus est defait.
          this.patient.infoTeleconsultation().subscribe({
            next: (r) => {
              this.info.set(r.data ?? null);
              if (!this.consultationsDuLieu().some((c) => c.id === this.idActeEnLigne())) this.idActeEnLigne.set(null);
            },
          });
        }
      },
    });
  }

  annuler(d: DemandeRendezVousView) {
    if (this.enCours()) return;
    this.enCours.set(true);
    this.patient.annulerDemandeRendezVous(d.id).subscribe({
      next: () => {
        this.enCours.set(false);
        this.charger();
      },
      error: (err) => {
        this.enCours.set(false);
        this.erreur(err, 'PATIENT.RDV.ERR_ANNULER');
        this.charger();
      },
    });
  }

  libelleStatut(s: StatutDemandeRendezVous): string {
    return this.i18n.t('PATIENT.RDV.STATUT.' + s);
  }
}
