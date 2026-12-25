// core/services/laboratoire.service.ts
// P2 — Laboratoire (EF-04) : appels /laboratoire/* (laborantin),
// /resultats/* (prescripteurs) et /patients/me/resultats/*.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponse } from '../models/api.model';
import { environment } from '../../../environments/environment';
import type {
  ChoixLaboratoiresView,
  ConfierDemandeDto,
  CreerOrdonnancePapierDto,
  CreerPatientComptoirDto,
  PatientCreeComptoirView,
  PatientRechercheView,
  FiltreConfiee,
  LaborantinView,
  RedirigerDemandeDto,
  ScanLaboratoireView,
  AlerteCritiqueView,
  DemandeAnalyseView,
  EnregistrerPrelevementDto,
  EvolutionResultatView,
  ExamenSuiviView,
  DeclarerPlateauDto,
  PlanifierPrelevementDto,
  PlateauTechniqueView,
  SaisirResultatsDto,
  TableauDeBordLaboView,
  ValiderResultatsDto,
} from '@baobaoheath/shared-types';

export interface PageDemandes { items: DemandeAnalyseView[]; total: number; page: number; limit: number }

@Injectable({ providedIn: 'root' })
export class LaboratoireService {

  /**
   * Le plateau technique : ce que ce laboratoire realise.
   *
   * Tant que rien n'est declare, tout est repute realisable -- `nonDeclare` le
   * dit, et l'ecran doit l'afficher : le premier qui coche un seul examen
   * croirait avoir ajoute alors qu'il aurait restreint.
   */
  plateauTechnique(): Observable<ApiResponse<PlateauTechniqueView>> {
    return this.api.get<ApiResponse<PlateauTechniqueView>>('/laboratoire/plateau-technique');
  }

  /** La declaration complete, en un geste : on remplace l'ensemble. */
  declarerPlateau(dto: DeclarerPlateauDto): Observable<ApiResponse<PlateauTechniqueView>> {
    return this.api.put<ApiResponse<PlateauTechniqueView>>('/laboratoire/plateau-technique', dto);
  }

  /**
   * Scan du QR patient au comptoir : ce qui reste a faire pour lui dans ce
   * laboratoire. Le scan ouvre une fenetre, pas le dossier.
   */
  scanPatient(qrCode: string): Observable<ApiResponse<ScanLaboratoireView>> {
    return this.api.get<ApiResponse<ScanLaboratoireView>>(`/laboratoire/scan/${encodeURIComponent(qrCode)}`);
  }

  private api = inject(ApiService);

  tableauDeBord(): Observable<ApiResponse<TableauDeBordLaboView>> {
    return this.api.get<ApiResponse<TableauDeBordLaboView>>('/laboratoire/tableau-de-bord');
  }

  fileDesDemandes(params: { statut?: string; q?: string; confiee?: FiltreConfiee; page?: number; limit?: number }): Observable<ApiResponse<PageDemandes>> {
    const query: Record<string, string> = {};
    if (params.statut) query['statut'] = params.statut;
    if (params.q) query['q'] = params.q;
    if (params.confiee) query['confiee'] = params.confiee;
    if (params.page) query['page'] = String(params.page);
    if (params.limit) query['limit'] = String(params.limit);
    return this.api.get<ApiResponse<PageDemandes>>('/laboratoire/demandes', query);
  }

  getDemande(id: string): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.get<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}`);
  }

  /** Les laboratoires vers lesquels renvoyer la demande (soi-meme exclu). */
  choixRedirection(id: string, toutLePays = false): Observable<ApiResponse<ChoixLaboratoiresView>> {
    return this.api.get<ApiResponse<ChoixLaboratoiresView>>(
      `/laboratoire/demandes/${id}/laboratoires`, toutLePays ? { toutLePays: 'true' } : {});
  }

  /** Renvoyer la demande vers un autre laboratoire, avant le prelevement. */
  redirigerDemande(id: string, dto: RedirigerDemandeDto): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/redirection`, dto);
  }

  // ── Lot O1 (2026-12-05) : confier une demande a un laborantin ─────────
  /** Les laborantins de la structure, avec ce qu'ils ont en cours. */
  laborantins(): Observable<ApiResponse<LaborantinView[]>> {
    return this.api.get<ApiResponse<LaborantinView[]>>('/laboratoire/laborantins');
  }

  /** Le responsable ou l'accueil confie ; le motif, si elle quitte un autre laborantin. */
  confier(id: string, dto: ConfierDemandeDto): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/confier`, dto);
  }

  /** Un laborantin prend une demande que personne n'a. */
  prendre(id: string): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/prendre`, {});
  }

  accuserReception(id: string): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/reception`, {});
  }

  planifierPrelevement(id: string, dto: PlanifierPrelevementDto): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/prelevement/planifier`, dto);
  }

  enregistrerPrelevement(id: string, dto: EnregistrerPrelevementDto): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/prelevement`, dto);
  }

  saisirResultats(id: string, dto: SaisirResultatsDto): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.put<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/resultats`, dto);
  }

  validerResultats(id: string, dto: ValiderResultatsDto): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/valider`, dto);
  }

  /** Compte rendu HTML servi par l'API, ouvert dans un onglet (cookies de session). */
  ouvrirCompteRendu(idDemande: string, cote: 'labo' | 'prescripteur' | 'patient' = 'labo'): void {
    const chemin = cote === 'patient'
      ? `/patients/me/demandes-analyse/${idDemande}/compte-rendu`
      : cote === 'prescripteur' ? `/resultats/demandes/${idDemande}/compte-rendu` : `/laboratoire/demandes/${idDemande}/compte-rendu`;
    window.open(`${environment.apiUrl}${chemin}`, '_blank', 'noopener');
  }

  // ── A1 (suite, 2026-12-25) : l'ordonnance papier au laboratoire autonome ─
  /** Chercher le patient par QR code, telephone ou nom (3 caracteres au moins). */
  rechercherPatients(q: string): Observable<ApiResponse<PatientRechercheView[]>> {
    return this.api.get<ApiResponse<PatientRechercheView[]>>('/laboratoire/patients', { q });
  }

  /** Creer son dossier au comptoir ; ses acces partent par e-mail s'il en a un. */
  creerPatient(dto: CreerPatientComptoirDto): Observable<ApiResponse<PatientCreeComptoirView>> {
    return this.api.post<ApiResponse<PatientCreeComptoirView>>('/laboratoire/patients', dto);
  }

  creerOrdonnancePapier(dto: CreerOrdonnancePapierDto): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>('/laboratoire/ordonnances-papier', dto);
  }

  /** La photo (ou le PDF) de l'ordonnance ; une nouvelle remplace l'ancienne. */
  joindrePhotoOrdonnance(id: string, fichier: File): Observable<ApiResponse<DemandeAnalyseView>> {
    // FormData : le navigateur fixe lui-meme l'en-tete et sa frontiere.
    const corps = new FormData();
    corps.append('photo', fichier, fichier.name);
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/photo-ordonnance`, corps);
  }

  /** La photo s'ouvre dans un onglet, servie par l'API au seul personnel du laboratoire. */
  ouvrirPhotoOrdonnance(id: string): void {
    window.open(`${environment.apiUrl}/laboratoire/demandes/${id}/photo-ordonnance`, '_blank', 'noopener');
  }

  /** Annuler une saisie d'ordonnance papier, avant le prelevement. */
  annulerOrdonnancePapier(id: string, motif: string): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/annuler`, { motif });
  }

  /** Valeur critique : le directeur (ou le laborantin) a appele le patient. */
  confirmerAppelPatient(id: string): Observable<ApiResponse<DemandeAnalyseView>> {
    return this.api.post<ApiResponse<DemandeAnalyseView>>(`/laboratoire/demandes/${id}/appel-patient`, {});
  }

  // ── Prescripteur ────────────────────────────────────────────────────
  mesAlertes(): Observable<ApiResponse<AlerteCritiqueView[]>> {
    return this.api.get<ApiResponse<AlerteCritiqueView[]>>('/resultats/alertes');
  }

  accuserAlerte(id: string): Observable<ApiResponse<AlerteCritiqueView>> {
    return this.api.post<ApiResponse<AlerteCritiqueView>>(`/resultats/alertes/${id}/accuser`, {});
  }

  examensSuivisPatient(idPatient: string): Observable<ApiResponse<ExamenSuiviView[]>> {
    return this.api.get<ApiResponse<ExamenSuiviView[]>>(`/resultats/patients/${idPatient}/examens-suivis`);
  }

  evolutionPatient(idPatient: string, codeLoinc: string): Observable<ApiResponse<EvolutionResultatView>> {
    return this.api.get<ApiResponse<EvolutionResultatView>>(`/resultats/patients/${idPatient}/evolution`, { codeLoinc });
  }

  // ── Patient ─────────────────────────────────────────────────────────
  mesExamensSuivis(): Observable<ApiResponse<ExamenSuiviView[]>> {
    return this.api.get<ApiResponse<ExamenSuiviView[]>>('/patients/me/resultats/examens-suivis');
  }

  monEvolution(codeLoinc: string): Observable<ApiResponse<EvolutionResultatView>> {
    return this.api.get<ApiResponse<EvolutionResultatView>>('/patients/me/resultats/evolution', { codeLoinc });
  }
}
