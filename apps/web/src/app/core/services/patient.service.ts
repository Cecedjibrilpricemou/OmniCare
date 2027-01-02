// core/services/patient.service.ts
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  ChoixApresAnnulation, SeanceTeleconsultationView, SecondeChanceDto,
  AdressePatientView,
  DefinirAdresseDto,
  DemandeCorrectionIdentiteView,
  DemanderCorrectionIdentiteDto,
  CompleterIdentiteDto,
  PharmaciesAlternativesView, CommandeView,
  FactureView,
  ModeRemise,
  ReponsePartielle,
  PayerCommandeDto,
  CreerDemandeRendezVousDto, DemandeRendezVousView, CarteAssuranceView,
  PartieDossier, AutorisationAccesDossierView,
  DeclarerConstantesDto, ServeursAppelView, SeancePatientView, TeleconsultationInfoView } from '@baobaoheath/shared-types';
import { ApiService } from './api.service';
import { Patient, PatientCreatePayload, PatientUpdatePayload, Consultation } from '../models/patient.model';
import { ApiResponse, PaginatedData } from '../models/api.model';

@Injectable({ providedIn: 'root' })
export class PatientService {

  /**
   * Les cartes d'assurance du patient connecte (lot assurance). Le QR de
   * chaque carte porte un jeton opaque ; c'est le comptoir qui le verifie.
   */
  mesCartesAssurance(): Observable<ApiResponse<CarteAssuranceView[]>> {
    return this.api.get<ApiResponse<CarteAssuranceView[]>>('/assurance/mes-cartes');
  }

  /** La photo d'une de ses cartes : le jeton voyage dans le corps, pas dans l'URL. */
  photoCarteAssurance(jetonCarte: string): Observable<Blob> {
    return this.api.postBlob('/assurance/mes-cartes/photo', { jetonCarte });
  }

  // ── Prise de rendez-vous a distance (addendum, point 6) ──────────
  // Le patient demande depuis chez lui ; le medecin repond en fixant l'heure.

  mesDemandesRendezVous(): Observable<ApiResponse<DemandeRendezVousView[]>> {
    return this.api.get<ApiResponse<DemandeRendezVousView[]>>('/patients/me/demandes-rendez-vous');
  }

  creerDemandeRendezVous(dto: CreerDemandeRendezVousDto): Observable<ApiResponse<DemandeRendezVousView>> {
    return this.api.post<ApiResponse<DemandeRendezVousView>>('/patients/me/demandes-rendez-vous', dto);
  }

  /** Lot T1 : la consultation en ligne est-elle ouverte, et a quelles conditions. */
  infoTeleconsultation(): Observable<ApiResponse<TeleconsultationInfoView>> {
    return this.api.get<ApiResponse<TeleconsultationInfoView>>('/patients/me/teleconsultation');
  }

  /** Lot T3 : « Je suis dans la salle ». Le clic note la presence. */
  entrerDansLaSalle(idRendezVous: string): Observable<ApiResponse<SeancePatientView>> {
    return this.api.post<ApiResponse<SeancePatientView>>(`/patients/me/teleconsultations/${idRendezVous}/salle`, {});
  }

  /** Lot T3 : sortir de la salle ; on pourra y revenir pendant la fenetre. */
  quitterLaSalle(idRendezVous: string): Observable<ApiResponse<SeancePatientView>> {
    return this.api.post<ApiResponse<SeancePatientView>>(`/patients/me/teleconsultations/${idRendezVous}/salle/quitter`, {});
  }

  /** Lot T4 : la temperature et le poids que le patient declare lui-meme. */
  declarerConstantes(idRendezVous: string, dto: DeclarerConstantesDto): Observable<ApiResponse<SeancePatientView>> {
    return this.api.post<ApiResponse<SeancePatientView>>(`/patients/me/teleconsultations/${idRendezVous}/constantes`, dto);
  }

  /** Lot T6 : annuler sa séance (selon la règle figée de la clinique). */
  annulerSeance(idRendezVous: string): Observable<ApiResponse<SeanceTeleconsultationView>> {
    return this.api.post<ApiResponse<SeanceTeleconsultationView>>(`/patients/me/teleconsultations/${idRendezVous}/annuler`, {});
  }

  /** Lot T6 : demander une autre heure, avant le délai ; l'accueil reprogramme. */
  demanderAutreHeure(idRendezVous: string): Observable<ApiResponse<SeanceTeleconsultationView>> {
    return this.api.post<ApiResponse<SeanceTeleconsultationView>>(`/patients/me/teleconsultations/${idRendezVous}/autre-heure`, {});
  }

  /** Lot T6 : après une annulation par la clinique, remboursement ou nouvelle heure. */
  choisirApresAnnulation(idRendezVous: string, choix: ChoixApresAnnulation): Observable<ApiResponse<SeanceTeleconsultationView>> {
    return this.api.post<ApiResponse<SeanceTeleconsultationView>>(`/patients/me/teleconsultations/${idRendezVous}/choix`, { choix });
  }

  /** Seconde chance : absent a une seance payee, le patient donne ses disponibilites. */
  envoyerSecondeChance(idRendezVous: string, dto: SecondeChanceDto): Observable<ApiResponse<SeanceTeleconsultationView>> {
    return this.api.post<ApiResponse<SeanceTeleconsultationView>>(`/patients/me/teleconsultations/${idRendezVous}/seconde-chance`, dto);
  }

  /** Seconde chance : la fenetre de l'espace patient a ete vue (une seule fois). */
  secondeChanceVue(idRendezVous: string): Observable<ApiResponse<SeanceTeleconsultationView>> {
    return this.api.post<ApiResponse<SeanceTeleconsultationView>>(`/patients/me/teleconsultations/${idRendezVous}/seconde-chance/vue`, {});
  }

  /** Lot T1 : les serveurs du relais, pour le test de l'appareil. */
  serveursTeleconsultation(): Observable<ApiResponse<ServeursAppelView>> {
    return this.api.get<ApiResponse<ServeursAppelView>>('/patients/me/teleconsultation/serveurs');
  }

  /** Lot T1 : 256 Ko a chronometrer, pour mesurer la connexion. */
  testDebitTeleconsultation(): Observable<Blob> {
    return this.api.getBlob('/patients/me/teleconsultation/test-debit');
  }

  annulerDemandeRendezVous(id: string): Observable<ApiResponse<DemandeRendezVousView>> {
    return this.api.post<ApiResponse<DemandeRendezVousView>>(`/patients/me/demandes-rendez-vous/${id}/annuler`, {});
  }

  private api = inject(ApiService);

  getMe(): Observable<ApiResponse<Patient>> {
    return this.api.get<ApiResponse<Patient>>('/patients/me');
  }

  updateMe(payload: PatientUpdatePayload): Observable<ApiResponse<Patient>> {
    return this.api.put<ApiResponse<Patient>>('/patients/me', payload);
  }

  /** M3 : l'adresse qui decide a quelles pharmacies part son ordonnance, et ou livrer. */
  monAdresse(): Observable<ApiResponse<AdressePatientView>> {
    return this.api.get<ApiResponse<AdressePatientView>>('/patients/me/adresse');
  }

  definirAdresse(dto: DefinirAdresseDto): Observable<ApiResponse<AdressePatientView>> {
    return this.api.put<ApiResponse<AdressePatientView>>('/patients/me/adresse', dto);
  }

  /** R15 : le patient demande une correction de son identite ; l'accueil decide. */
  mesDemandesCorrection(): Observable<ApiResponse<DemandeCorrectionIdentiteView[]>> {
    return this.api.get<ApiResponse<DemandeCorrectionIdentiteView[]>>('/patients/me/demandes-correction');
  }

  demanderCorrection(dto: DemanderCorrectionIdentiteDto): Observable<ApiResponse<DemandeCorrectionIdentiteView>> {
    return this.api.post<ApiResponse<DemandeCorrectionIdentiteView>>('/patients/me/demandes-correction', dto);
  }

  /** Le code PIN qui ouvre le dossier par USSD ; le mot de passe du compte est exige. */
  /** 2026-12-06 : completer une fois la date de naissance et le sexe inventes a l'inscription. */
  completerIdentite(dto: CompleterIdentiteDto): Observable<ApiResponse<Patient>> {
    return this.api.put<ApiResponse<Patient>>('/patients/me/identite', dto);
  }

  definirPinUssd(pin: string, motDePasse: string): Observable<ApiResponse<void>> {
    return this.api.put<ApiResponse<void>>('/patients/me/pin-ussd', { pin, motDePasse });
  }

  setStructurePreferee(idStructure: string | null): Observable<ApiResponse<Patient>> {
    return this.api.put<ApiResponse<Patient>>('/patients/me/structure', { idStructure });
  }

  exportDossier(): Observable<Blob> {
    return this.api.getBlob('/patients/me/export');
  }

  getPatients(page = 1, limit = 20, prefecture?: string, search?: string): Observable<ApiResponse<PaginatedData<Patient>>> {
    const params: Record<string, string> = { page: page.toString(), limit: limit.toString() };
    if (prefecture) params['prefecture'] = prefecture;
    if (search) params['search'] = search;
    return this.api.get<ApiResponse<PaginatedData<Patient>>>('/patients', params);
  }

  // L'API renvoie { success, data: Consultation[], meta } : `data` est un
  // tableau, pas une enveloppe paginee.
  getMyConsultations(limit = 5): Observable<ApiResponse<Consultation[]>> {
    return this.api.get<ApiResponse<Consultation[]>>('/patients/me/consultations', { limit: limit.toString() });
  }

  getPatientByQr(qrCode: string): Observable<ApiResponse<Patient>> {
    return this.api.get<ApiResponse<Patient>>(`/patients/qr/${qrCode}`);
  }

  getPatientById(id: string): Observable<ApiResponse<Patient>> {
    return this.api.get<ApiResponse<Patient>>(`/patients/${id}`);
  }

  // --- P6 / EF-07 : la commande en pharmacie ---------------------------

  /**
   * Les commandes du patient.
   *
   * Il n'avait aucun moyen de les voir : l'appel partait, une pharmacie
   * prenait, et c'est pourtant à lui de dire comment être servi.
   */
  mesCommandes(): Observable<ApiResponse<CommandeView[]>> {
    return this.api.get<ApiResponse<CommandeView[]>>('/commandes/mes-commandes');
  }

  /** Ou trouver ses medicaments quand aucune pharmacie n'a pris la commande (EF-07-06). */
  alternativesCommande(id: string): Observable<ApiResponse<PharmaciesAlternativesView>> {
    return this.api.get<ApiResponse<PharmaciesAlternativesView>>(`/commandes/${id}/alternatives`);
  }

  /** Retrait ou livraison. **Le retrait n'est pas un repli.** */
  /**
   * Repondre a une proposition partielle : accepter et faire relancer le
   * manquant, accepter seul, ou refuser.
   */
  repondrePropositionPartielle(idCommande: string, reponse: ReponsePartielle): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/reponse-partielle`, { reponse });
  }

  /** Pour une livraison, l'heure precise est exigee (EF-10-09). */
  choisirModeRemise(idCommande: string, mode: ModeRemise, livraisonSouhaiteeA?: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/mode-remise`, livraisonSouhaiteeA ? { mode, livraisonSouhaiteeA } : { mode });
  }

  /** EF-10-09 : changer l'heure de livraison, tant que le colis n'est pas parti. */
  changerHeureLivraison(idCommande: string, livraisonSouhaiteeA: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/heure-livraison`, { livraisonSouhaiteeA });
  }

  /**
   * Payer le panier de la commande.
   *
   * **Aucun montant n'est envoyé.** Il est figé en base au chiffrage par
   * l'officine ; un montant qui part du navigateur est un montant qu'on peut
   * baisser. Ce qui revient est la facture, avec son lien de paiement — et
   * c'est le rappel de la passerelle qui fera avancer la commande, pas cet
   * appel.
   */
  payerCommande(idCommande: string, dto: PayerCommandeDto): Observable<ApiResponse<FactureView>> {
    return this.api.post<ApiResponse<FactureView>>(`/commandes/${idCommande}/payer`, dto);
  }

  /** Renoncer, avec un motif. */
  annulerCommande(idCommande: string, motif: string): Observable<ApiResponse<CommandeView>> {
    return this.api.post<ApiResponse<CommandeView>>(`/commandes/${idCommande}/annuler`, { motif });
  }

  // ── L'acces des medecins a son historique ─────────────────────────
  /** Les demandes recues et les accords donnes, en attente d'abord. */
  mesAccesDossier(): Observable<ApiResponse<AutorisationAccesDossierView[]>> {
    return this.api.get<ApiResponse<AutorisationAccesDossierView[]>>('/patients/me/acces-dossier');
  }

  /**
   * Accepter, refuser une demande, ou retirer un accord : effet immediat.
   * Pour accorder, les parties partagees (EF-02-05) ; sans elles, tout.
   */
  repondreAccesDossier(id: string, geste: 'accorder' | 'refuser' | 'retirer', parties?: PartieDossier[]): Observable<ApiResponse<AutorisationAccesDossierView>> {
    return this.api.post<ApiResponse<AutorisationAccesDossierView>>(
      `/patients/me/acces-dossier/${id}/${geste}`, geste === 'accorder' && parties ? { parties } : {});
  }

  /** Changer ce qu'on partage avec ce medecin, sans retirer l'accord. */
  modifierPartiesAcces(id: string, parties: PartieDossier[]): Observable<ApiResponse<AutorisationAccesDossierView>> {
    return this.api.put<ApiResponse<AutorisationAccesDossierView>>(`/patients/me/acces-dossier/${id}/parties`, { parties });
  }
}
