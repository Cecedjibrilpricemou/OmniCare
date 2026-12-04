// core/services/hospitalisation.service.ts — l'hospitalisation (l'argent des
// cliniques, lot 7a, 2026-12-04).
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  AccordAssureurSejourDto,
  AdministrerSoinDto,
  AjouterLignePlanDto,
  ApiResponse,
  ArreterLignePlanDto,
  HospitaliserDto,
  InstallerSejourDto,
  PlanSoinsView,
  SejourView,
  SoinsAFaireView,
  SortieSejourDto,
  ValiderSortieDto,
} from '@baobaoheath/shared-types';
import { ApiService } from './api.service';

@Injectable({ providedIn: 'root' })
export class HospitalisationService {
  private readonly api = inject(ApiService);

  /** Les hospitalisations en attente d'un lit et en cours ; `miens` : celles du medecin. */
  lister(miens = false): Observable<ApiResponse<SejourView[]>> {
    return this.api.get<ApiResponse<SejourView[]>>('/hospitalisations', miens ? { miens: '1' } : undefined);
  }

  deLaVisite(idEpisode: string): Observable<ApiResponse<SejourView | null>> {
    return this.api.get<ApiResponse<SejourView | null>>(`/hospitalisations/visites/${idEpisode}`);
  }

  hospitaliser(idEpisode: string, dto: HospitaliserDto): Observable<ApiResponse<SejourView>> {
    return this.api.post<ApiResponse<SejourView>>(`/hospitalisations/visites/${idEpisode}`, dto);
  }

  annuler(id: string): Observable<ApiResponse<SejourView>> {
    return this.api.post<ApiResponse<SejourView>>(`/hospitalisations/${id}/annuler`, {});
  }

  installer(id: string, dto: InstallerSejourDto): Observable<ApiResponse<SejourView>> {
    return this.api.post<ApiResponse<SejourView>>(`/hospitalisations/${id}/installer`, dto);
  }

  transferer(id: string, dto: InstallerSejourDto): Observable<ApiResponse<SejourView>> {
    return this.api.post<ApiResponse<SejourView>>(`/hospitalisations/${id}/transferer`, dto);
  }

  sortie(id: string, dto: SortieSejourDto): Observable<ApiResponse<SejourView>> {
    return this.api.post<ApiResponse<SejourView>>(`/hospitalisations/${id}/sortie`, dto);
  }

  /** Lot 7b : l'accueil ou la caisse valide la sortie decidee par le medecin. */
  validerSortie(id: string, dto: ValiderSortieDto): Observable<ApiResponse<SejourView>> {
    return this.api.post<ApiResponse<SejourView>>(`/hospitalisations/${id}/valider-sortie`, dto);
  }

  /** Lot 7b : l'accord prealable recu de l'assureur. */
  noterAccord(id: string, dto: AccordAssureurSejourDto): Observable<ApiResponse<SejourView>> {
    return this.api.post<ApiResponse<SejourView>>(`/hospitalisations/${id}/accord-assureur`, dto);
  }

  // ── Le plan de soins (lot 8a) : les soignants seulement ──────────
  plan(idSejour: string): Observable<ApiResponse<PlanSoinsView>> {
    return this.api.get<ApiResponse<PlanSoinsView>>(`/hospitalisations/${idSejour}/plan`);
  }

  ajouterLigne(idSejour: string, dto: AjouterLignePlanDto): Observable<ApiResponse<PlanSoinsView>> {
    return this.api.post<ApiResponse<PlanSoinsView>>(`/hospitalisations/${idSejour}/plan`, dto);
  }

  arreterLigne(idLigne: string, dto: ArreterLignePlanDto): Observable<ApiResponse<PlanSoinsView>> {
    return this.api.post<ApiResponse<PlanSoinsView>>(`/hospitalisations/plan/${idLigne}/arreter`, dto);
  }

  administrer(idLigne: string, dto: AdministrerSoinDto): Observable<ApiResponse<PlanSoinsView>> {
    return this.api.post<ApiResponse<PlanSoinsView>>(`/hospitalisations/plan/${idLigne}/administrer`, dto);
  }

  /** Ce qui est a faire maintenant ou en retard, patient par patient. */
  soinsAFaire(): Observable<ApiResponse<SoinsAFaireView[]>> {
    return this.api.get<ApiResponse<SoinsAFaireView[]>>('/hospitalisations/soins-a-faire');
  }
}
