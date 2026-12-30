// features/patient/commandes/commandes.component.ts
//
// Les commandes du patient, et le choix du mode de remise (P6 / EF-07).
//
// **Le retrait n'est pas un repli.** Beaucoup de patients habitent à côté
// d'une pharmacie et iront chercher eux-mêmes ; la livraison n'est jamais
// imposée. Les deux choix se présentent à égalité, et aucun n'est
// présélectionné.
//
// Le patient ne voyait rien jusqu'ici : l'appel partait, une pharmacie
// prenait la commande, et c'est à lui de dire comment être servi — sans
// qu'aucun écran ne le lui demande.
//
// **Une pharmacie peut ne proposer qu'une partie.** Le patient voit ce
// qu'elle a, ce qui manque, et jusqu'à quand répondre ; il choisit d'accepter
// et de faire chercher le reste ailleurs, d'accepter seul, ou de refuser.
// Rien n'est servi ni payé sans sa réponse.
import { texteGarde } from '../../../shared/utils/etat-garde';
import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ToastrService } from 'ngx-toastr';
import type {
  CommandeView, EtatOuvertureView, ModePaiement, ModeRemise, OffreCourseView, PharmacieAlternativeView,
  PharmaciesAlternativesView, ReponsePartielle,
} from '@baobaoheath/shared-types';
import { RouterLink } from '@angular/router';
import { CourseService } from '../../../core/services/course.service';
import { PatientService } from '../../../core/services/patient.service';
import { AuthService } from '../../../core/services/auth.service';
import { QrScannerComponent } from '../../../shared/components/qr-scanner/qr-scanner.component';
import { ColonneExport, ExportListeComponent } from '../../../shared/components/export-liste/export-liste.component';
import { TranslatePipe } from '../../../shared/pipes/translate.pipe';
import { I18nService } from '../../../shared/services/i18n.service';
import { SuiviTrajetComponent } from './suivi-trajet/suivi-trajet.component';
import { heuresProposees, joursProposes, jourEtHeure, libelleHeure, libelleJour, versIso } from '../../../shared/utils/heure-livraison';

@Component({
  selector: 'app-patient-commandes',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslatePipe, ExportListeComponent, QrScannerComponent, SuiviTrajetComponent],
  templateUrl: './commandes.component.html',
  styleUrl: './commandes.component.scss',
})
export class PatientCommandesComponent implements OnInit {
  private patient = inject(PatientService);
  private auth = inject(AuthService);
  private coursesService = inject(CourseService);
  private toastr = inject(ToastrService);
  private i18n = inject(I18nService);

  commandes = signal<CommandeView[]>([]);

  readonly colonnes: ColonneExport<CommandeView>[] = [
    { titre: 'EXPORT.COL.ORDONNANCE', valeur: (c) => c.numeroOrdonnance },
    { titre: 'EXPORT.COL.PHARMACIE', valeur: (c) => c.pharmacie?.nom },
    { titre: 'EXPORT.COL.QUARTIER', valeur: (c) => c.pharmacie?.quartier ?? c.quartierRecherche },
    { titre: 'EXPORT.COL.LIGNES', valeur: (c) => c.lignes.length, nombre: true },
    { titre: 'EXPORT.COL.REMISE', valeur: (c) => c.modeRemise },
    { titre: 'EXPORT.COL.STATUT', valeur: (c) => c.statut },
    { titre: 'EXPORT.COL.DEMANDEE_LE', valeur: (c) => new Date(c.creeLe) },
  ];
  chargement = signal(true);
  enCours = signal<string | null>(null);
  /** EF-10-10 : la commande dont la carte de suivi est ouverte. */
  readonly suiviOuvert = signal<string | null>(null);
  readonly offresCourse = signal<Record<string, OffreCourseView[]>>({});
  readonly chargementOffres = signal<Record<string, boolean>>({});
  readonly renonceLivraison = signal<CommandeView | null>(null);
  readonly motifRenoncementLivraison = signal('');
  readonly receptionAConfirmer = signal<CommandeView | null>(null);

  /**
   * Celles qu'une pharmacie a prises et qui avancent.
   *
   * **Toute la vie de la commande tient sur cette carte** : le choix du mode,
   * le montant quand il arrive, le paiement, puis l'attente. Separer chaque
   * etat en section obligerait le patient a chercher sa commande ailleurs
   * chaque fois qu'elle avance.
   */
  readonly prises = computed(() =>
    this.commandes().filter((c) => !['RECHERCHE_PHARMACIE', 'SANS_PHARMACIE', 'CLOTUREE', 'ANNULEE']
      .includes(c.statut)));

  /** Ce qui est termine, pour memoire. */
  readonly terminees = computed(() =>
    this.commandes().filter((c) => ['CLOTUREE', 'ANNULEE'].includes(c.statut)));

  /** La commande qu'on paie, et ce qu'on a saisi. */
  cible = signal<CommandeView | null>(null);
  modePaiement = signal<ModePaiement>('ORANGE_MONEY');
  numeroOperateur = signal('');

  /** Celle a laquelle on renonce, et pourquoi. */
  renonce = signal<CommandeView | null>(null);
  motif = signal('');

  /** Celles qui cherchent encore une officine. */
  readonly enRecherche = computed(() =>
    this.commandes().filter((c) => c.statut === 'RECHERCHE_PHARMACIE'));

  /** Celles qu'aucune pharmacie du quartier n'a pu servir. */
  readonly sansPharmacie = computed(() =>
    this.commandes().filter((c) => c.statut === 'SANS_PHARMACIE'));

  // ── Le montant, et le paiement (P6 / EF-07-02) ──────────────────────

  /** Le libelle de l'etat : le patient doit savoir ce qu'on attend de lui. */
  libelleEtat(statut: string): string {
    return this.i18n.t(`PATIENT.COMMANDES.ETAT_${statut}`);
  }

  chargerOffres(c: CommandeView): void {
    if (!c.idCourse) return;
    this.chargementOffres.update((items) => ({ ...items, [c.idCourse!]: true }));
    this.coursesService.offresCommande(c.id).subscribe({
      next: (response) => {
        this.offresCourse.update((items) => ({ ...items, [c.idCourse!]: response.data ?? [] }));
        this.chargementOffres.update((items) => ({ ...items, [c.idCourse!]: false }));
      },
      error: (error: unknown) => {
        this.chargementOffres.update((items) => ({ ...items, [c.idCourse!]: false }));
        const e = error as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  offresPour(c: CommandeView): OffreCourseView[] {
    return c.idCourse ? this.offresCourse()[c.idCourse] ?? [] : [];
  }

  choisirLivreur(c: CommandeView, offre: OffreCourseView): void {
    if (!c.idCourse || this.enCours()) return;
    this.enCours.set(c.id);
    this.coursesService.choisirOffre(c.id, { idOffre: offre.id }).subscribe({
      next: () => {
        this.enCours.set(null);
        this.toastr.success(this.i18n.t('PATIENT.COMMANDES.COURSE_CHOISIE'));
        this.charger();
      },
      error: (error: unknown) => {
        this.enCours.set(null);
        const e = error as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  /** R1 : apres le delai final sans offre, le patient relance la recherche d'un livreur. */
  relancerLivraison(c: CommandeView): void {
    if (!c.idCourse || this.enCours()) return;
    this.enCours.set(c.id);
    this.coursesService.relancer(c.idCourse).subscribe({
      next: () => {
        this.enCours.set(null);
        this.toastr.success(this.i18n.t('PATIENT.COMMANDES.RELANCER_LIVRAISON_OK'));
        this.charger();
      },
      error: (error: unknown) => {
        this.enCours.set(null);
        const e = error as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  demanderRenoncementLivraison(c: CommandeView): void {
    this.motifRenoncementLivraison.set('');
    this.renonceLivraison.set(c);
  }

  fermerRenoncementLivraison(): void {
    this.renonceLivraison.set(null);
  }

  peutRenoncerLivraison(): boolean {
    return !this.enCours() && this.motifRenoncementLivraison().trim().length >= 5;
  }

  confirmerRenoncementLivraison(): void {
    const c = this.renonceLivraison();
    if (!c?.idCourse || !this.peutRenoncerLivraison()) return;
    this.enCours.set(c.id);
    this.coursesService.renoncer(c.idCourse, { motif: this.motifRenoncementLivraison().trim() }).subscribe({
      next: () => {
        this.enCours.set(null);
        this.renonceLivraison.set(null);
        this.toastr.success(this.i18n.t('PATIENT.COMMANDES.RENONCER_LIVRAISON_OK'));
        this.charger();
      },
      error: (error: unknown) => {
        this.enCours.set(null);
        const e = error as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  // ── La reception par le bon de remise (EF-10-06) ─────────────────
  //
  // Un bon a ete imprime : le client scanne son QR code, ou tape son code a
  // six chiffres, puis dit « tout recu » ou « il y a un probleme ».
  readonly codeBon = signal('');
  readonly jetonScanne = signal('');
  readonly scannerBon = signal(false);
  readonly problemeReception = signal(false);
  readonly detailProbleme = signal('');

  demanderConfirmationReception(c: CommandeView): void {
    this.codeBon.set('');
    this.jetonScanne.set('');
    this.scannerBon.set(false);
    this.problemeReception.set(false);
    this.detailProbleme.set('');
    this.receptionAConfirmer.set(c);
  }

  bonScanne(texte: string): void {
    this.jetonScanne.set(texte);
    this.scannerBon.set(false);
  }

  /** La preuve est la : QR scanne, ou code a six chiffres ; et un probleme se decrit. */
  peutConfirmerParBon(): boolean {
    if (this.enCours()) return false;
    const preuve = !!this.jetonScanne() || /^\d{6}$/.test(this.codeBon().replace(/\s/g, ''));
    return preuve && (!this.problemeReception() || this.detailProbleme().trim().length >= 5);
  }

  confirmerParBon(): void {
    const c = this.receptionAConfirmer();
    if (!c?.idCourse || !this.peutConfirmerParBon()) return;
    const probleme = this.problemeReception();
    this.enCours.set(c.id);
    this.coursesService.confirmerReception({
      ...(this.jetonScanne() ? { jeton: this.jetonScanne() } : { idCourse: c.idCourse, code: this.codeBon().replace(/\s/g, '') }),
      resultat: probleme ? 'PROBLEME' : 'TOUT_RECU',
      ...(probleme ? { detail: this.detailProbleme().trim() } : {}),
    }).subscribe({
      next: () => {
        this.enCours.set(null);
        this.receptionAConfirmer.set(null);
        this.toastr.success(this.i18n.t(probleme ? 'PATIENT.RECEPTION.PROBLEME_OK' : 'PATIENT.COMMANDES.RECEPTION_OK', { numero: '' }));
        this.charger();
      },
      error: (error: unknown) => {
        this.enCours.set(null);
        const e = error as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  confirmerReception(): void {
    const c = this.receptionAConfirmer();
    if (!c?.idCourse || this.enCours()) return;
    this.enCours.set(c.id);
    this.coursesService.declarerRecu(c.idCourse).subscribe({
      next: () => {
        this.enCours.set(null);
        this.receptionAConfirmer.set(null);
        this.toastr.success(this.i18n.t('PATIENT.COMMANDES.RECEPTION_OK'));
        this.charger();
      },
      error: (error: unknown) => {
        this.enCours.set(null);
        const e = error as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  montant(gnf: number | null | undefined): string {
    return gnf == null ? '—' : new Intl.NumberFormat('fr-FR').format(gnf);
  }

  readonly modes: ReadonlyArray<{ valeur: ModePaiement; libelle: string }> = [
    { valeur: 'ORANGE_MONEY', libelle: 'Orange Money' },
    { valeur: 'MTN_MOMO', libelle: 'MTN MoMo' },
    { valeur: 'ESPECES', libelle: 'Especes' },
  ];

  /** Une commande livree se paie par telephone : pas d'especes a la porte (2026-11-30). */
  modesPour(c: CommandeView): ReadonlyArray<{ valeur: ModePaiement; libelle: string }> {
    return c.modeRemise === 'LIVRAISON' ? this.modes.filter((m) => m.valeur !== 'ESPECES') : this.modes;
  }

  ouvrirPaiement(c: CommandeView): void {
    this.modePaiement.set('ORANGE_MONEY');
    // Le numero du compte, deja rempli : la demande de paiement y arrivera.
    // Le patient peut le changer pour payer depuis un autre telephone.
    this.numeroOperateur.set(this.auth.currentUser()?.telephone ?? '');
    this.cible.set(c);
  }

  fermerPaiement(): void {
    this.cible.set(null);
  }

  /** Le mobile money demande un numero ; les especes non. */
  peutPayer(): boolean {
    if (this.enCours()) return false;
    if (this.modePaiement() === 'ESPECES') return true;
    return this.numeroOperateur().trim().length >= 6;
  }

  /**
   * Lancer le paiement.
   *
   * **Aucun montant n'est envoye** : il est fige en base au chiffrage. Ce qui
   * revient est la facture, avec son lien — et c'est le rappel de la
   * passerelle qui fera avancer la commande, jamais cet ecran. Rien ne se
   * decide tout seul ici : ni compte a rebours, ni redirection, parce qu'un
   * paiement mobile prend une minute comme cinq.
   */
  payer(): void {
    const c = this.cible();
    if (!c || !this.peutPayer()) return;
    this.enCours.set(c.id);

    const numero = this.numeroOperateur().trim();
    this.patient.payerCommande(c.id, {
      modePaiement: this.modePaiement(),
      ...(numero ? { numeroOperateur: numero } : {}),
    }).subscribe({
      next: (r) => {
        this.enCours.set(null);
        this.cible.set(null);
        const url = r.data?.urlPaiement;
        if (r.data?.statut === 'PAYEE') {
          // Confirme d'emblee (le mode demo, 2026-12-30) : rien a attendre.
          this.toastr.success(this.i18n.t('PATIENT.PAIEMENTS.PAIEMENT_EFFECTUE'));
        } else if (!url && this.modePaiement() !== 'ESPECES') {
          // La demande est partie sur son telephone : il confirme avec son
          // code secret, par le menu de son operateur.
          this.toastr.info(this.i18n.t('PATIENT.COMMANDES.PAIEMENT_TELEPHONE', { numero }), '', { timeOut: 12000 });
        } else if (url) {
          // Un nouvel onglet : le patient revient sur la plateforme ensuite,
          // et ne perd pas sa place.
          window.open(url, '_blank', 'noopener');
          this.toastr.info(this.i18n.t('PATIENT.COMMANDES.PAIEMENT_OUVERT'));
        } else {
          this.toastr.info(this.i18n.t('PATIENT.COMMANDES.PAIEMENT_ESPECES'));
        }
        this.charger();
      },
      error: (err) => {
        this.enCours.set(null);
        const e = err as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  // ── Renoncer ────────────────────────────────────────────────────────

  demanderRenoncement(c: CommandeView): void {
    this.motif.set('');
    this.renonce.set(c);
  }

  fermerRenoncement(): void {
    this.renonce.set(null);
  }

  peutRenoncer(): boolean {
    return !this.enCours() && this.motif().trim().length >= 5;
  }

  confirmerRenoncement(): void {
    const c = this.renonce();
    if (!c || !this.peutRenoncer()) return;
    this.enCours.set(c.id);
    this.patient.annulerCommande(c.id, this.motif().trim()).subscribe({
      next: () => {
        this.enCours.set(null);
        this.renonce.set(null);
        this.toastr.success(this.i18n.t('PATIENT.COMMANDES.RENONCE_OK'));
        this.charger();
      },
      error: (err) => {
        this.enCours.set(null);
        const e = err as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  ngOnInit(): void {
    this.charger();
  }

  // ── La pharmacie alternative (EF-07-06, 2026-11-29) ───────────────
  // Aucune pharmacie n'a pris la commande : la plateforme dit ou trouver les
  // medicaments, selon le stock declare des officines. Le patient s'y rend
  // avec son ordonnance ; rien ne leur est envoye.
  readonly alternatives = signal<Record<string, PharmaciesAlternativesView | 'chargement' | 'erreur'>>({});

  private chargerAlternatives(c: CommandeView): void {
    this.alternatives.update((a) => ({ ...a, [c.id]: 'chargement' }));
    this.patient.alternativesCommande(c.id).subscribe({
      next: (r) => this.alternatives.update((a) => ({ ...a, [c.id]: r.data ?? { produits: [], completes: [], paires: [] } })),
      error: () => this.alternatives.update((a) => ({ ...a, [c.id]: 'erreur' })),
    });
  }

  /** « Kipé · Ratoma · Conakry » : du plus precis au plus large, sans doublon. */
  lieuAlternative(p: PharmacieAlternativeView): string {
    return [p.quartier, p.commune, p.prefecture]
      .map((v) => (v ?? '').trim())
      .filter((v, i, tous) => v && tous.indexOf(v) === i)
      .join(' · ');
  }

  /** Trois etats, jamais deux : « horaires non renseignes » n'est pas « ferme ». */
  ouvertureAlternative(o: EtatOuvertureView): { cle: string; heure?: string; jour?: string } {
    // A2 : de garde, elle ouvre sa porte quand les autres sont fermees.
    const garde = texteGarde(o);
    if (garde) return garde;
    if (o.ouvert === null) return { cle: 'PUBLIC.MAP.HOURS_UNKNOWN' };
    if (!o.ouvert) return { cle: 'PUBLIC.MAP.CLOSED' };
    if (o.permanent) return { cle: 'PUBLIC.MAP.OPEN_ALWAYS' };
    return o.fermeA ? { cle: 'PUBLIC.MAP.OPEN_UNTIL', heure: o.fermeA } : { cle: 'PUBLIC.MAP.OPEN' };
  }

  charger(): void {
    this.chargement.set(true);
    this.patient.mesCommandes().subscribe({
      next: (r) => {
        const data = r.data ?? [];
        this.commandes.set(data);
        this.chargement.set(false);
        data.filter((c) => c.statut === 'PRETE_POUR_LIVRAISON' && c.statutCourse === 'APPEL_OFFRES')
          .forEach((c) => this.chargerOffres(c));
        data.filter((c) => c.statut === 'SANS_PHARMACIE').forEach((c) => this.chargerAlternatives(c));
      },
      error: () => {
        this.chargement.set(false);
        this.toastr.error(this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  totalBoites(c: CommandeView): number {
    return c.lignes.reduce((t, l) => t + l.quantite, 0);
  }

  /**
   * Le dosage, sauf quand le libellé le porte déjà : le catalogue l'y met
   * souvent, et l'afficher à côté le répète.
   */
  dosageUtile(libelle: string, dosage?: string | null): string | null {
    if (!dosage) return null;
    return libelle.toLowerCase().includes(dosage.toLowerCase()) ? null : dosage;
  }

  /** La reponse a une proposition partielle : le serveur fait le reste. */
  repondrePartiel(c: CommandeView, reponse: ReponsePartielle): void {
    if (this.enCours()) return;
    this.enCours.set(c.id);
    this.patient.repondrePropositionPartielle(c.id, reponse).subscribe({
      next: () => {
        this.enCours.set(null);
        this.toastr.success(this.i18n.t(`PATIENT.COMMANDES.PARTIEL_OK_${reponse}`));
        this.charger();
      },
      error: (err) => {
        this.enCours.set(null);
        const e = err as { error?: { error?: string } };
        // Le delai a pu expirer pendant qu'il hesitait : le serveur le dit.
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
        this.charger();
      },
    });
  }

  choisir(c: CommandeView, mode: ModeRemise): void {
    if (this.enCours()) return;
    this.enCours.set(c.id);
    this.patient.choisirModeRemise(c.id, mode).subscribe({
      next: () => {
        this.enCours.set(null);
        this.toastr.success(this.i18n.t(`PATIENT.COMMANDES.CHOISI_${mode}`));
        this.charger();
      },
      error: (err) => {
        this.enCours.set(null);
        const e = err as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  // ── L'heure de livraison (EF-10-09) ──────────────────────────────────
  // Le patient choisit un jour et une heure precise, par quart d'heure. A
  // la premiere fois, aucune heure n'est preselectionnee : il la choisit.
  readonly heurePour = signal<CommandeView | null>(null);
  readonly jours = signal<string[]>([]);
  readonly jourChoisi = signal('');
  readonly heureChoisie = signal('');
  readonly heures = computed(() => (this.jourChoisi() ? heuresProposees(this.jourChoisi()) : []));
  private changementHeure = false;

  ouvrirHeure(c: CommandeView, changement: boolean): void {
    const jours = joursProposes();
    const actuelle = changement && c.livraisonSouhaiteeA ? new Date(c.livraisonSouhaiteeA).toISOString() : null;
    const jour = actuelle && jours.includes(actuelle.slice(0, 10)) ? actuelle.slice(0, 10) : (jours[0] ?? '');
    this.jours.set(jours);
    this.jourChoisi.set(jour);
    const heure = actuelle?.slice(11, 16) ?? '';
    this.heureChoisie.set(jour && heuresProposees(jour).includes(heure) ? heure : '');
    this.changementHeure = changement;
    this.heurePour.set(c);
  }

  choisirJour(jour: string): void {
    this.jourChoisi.set(jour);
    if (!heuresProposees(jour).includes(this.heureChoisie())) this.heureChoisie.set('');
  }

  confirmerHeure(): void {
    const c = this.heurePour();
    if (!c || !this.jourChoisi() || !this.heureChoisie() || this.enCours()) return;
    const iso = versIso(this.jourChoisi(), this.heureChoisie());
    const changement = this.changementHeure;
    this.enCours.set(c.id);
    const appel = changement
      ? this.patient.changerHeureLivraison(c.id, iso)
      : this.patient.choisirModeRemise(c.id, 'LIVRAISON', iso);
    appel.subscribe({
      next: () => {
        this.enCours.set(null);
        this.heurePour.set(null);
        this.toastr.success(this.i18n.t(changement ? 'PATIENT.COMMANDES.HEURE_CHANGEE' : 'PATIENT.COMMANDES.CHOISI_LIVRAISON'));
        this.charger();
      },
      error: (err) => {
        this.enCours.set(null);
        const e = err as { error?: { error?: string } };
        this.toastr.error(e?.error?.error ?? this.i18n.t('COMMON.ERROR_GENERIC'));
      },
    });
  }

  /** Tant que le colis n'est pas remis au livreur. */
  heureModifiable(c: CommandeView): boolean {
    return c.modeRemise === 'LIVRAISON'
      && ['PRISE_EN_CHARGE', 'A_PAYER', 'PAYEE', 'EN_PREPARATION', 'PRETE_POUR_LIVRAISON'].includes(c.statut);
  }

  libelleJour(jour: string): string {
    return libelleJour(jour, this.i18n.lang());
  }

  libelleHeure(heure: string): string {
    return libelleHeure(heure, this.i18n.lang());
  }

  /** EF-10-09 : le jour et l'heure de livraison choisis par le patient. */
  quand(iso: string | Date): { jour: string; heure: string } {
    return jourEtHeure(iso, this.i18n.lang());
  }

  libelleMode(m: string | null | undefined): string {
    return m ? this.i18n.t(`PATIENT.COMMANDES.MODE_${m}`) : '';
  }
}
