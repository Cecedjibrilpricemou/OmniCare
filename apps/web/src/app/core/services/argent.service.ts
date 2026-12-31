// R1 / R2 (2026-12-26) : la commission, le compte de reversement, le releve.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiResponse } from '../models/api.model';
import type {
  AjouterRegularisationDto, BilanStructureView, BilanStructuresView, ChangerCompteReversementDto, CommissionsView, CompteReversementView, FixerCommissionDto,
  MesRelevesView, ReleveAdminView, ReleveMensuelView,
} from '@baobaoheath/shared-types';
import { ApiService } from './api.service';

@Injectable({ providedIn: 'root' })
export class ArgentService {
  private readonly api = inject(ApiService);

  compte(): Observable<ApiResponse<CompteReversementView>> {
    return this.api.get<ApiResponse<CompteReversementView>>('/argent/compte');
  }
  changerCompte(dto: ChangerCompteReversementDto): Observable<ApiResponse<CompteReversementView>> {
    return this.api.put<ApiResponse<CompteReversementView>>('/argent/compte', dto);
  }
  releves(): Observable<ApiResponse<MesRelevesView>> {
    return this.api.get<ApiResponse<MesRelevesView>>('/argent/releves');
  }
  releve(mois: string): Observable<ApiResponse<ReleveMensuelView>> {
    return this.api.get<ApiResponse<ReleveMensuelView>>(`/argent/releves/${mois}`);
  }

  // Le super admin.
  commissions(): Observable<ApiResponse<CommissionsView>> {
    return this.api.get<ApiResponse<CommissionsView>>('/argent/admin/commissions');
  }
  fixerCommission(dto: FixerCommissionDto): Observable<ApiResponse<CommissionsView>> {
    return this.api.post<ApiResponse<CommissionsView>>('/argent/admin/commissions', dto);
  }
  relevesDuMois(mois: string): Observable<ApiResponse<ReleveAdminView[]>> {
    return this.api.get<ApiResponse<ReleveAdminView[]>>('/argent/admin/releves', { mois });
  }
  releveAdmin(mois: string, idStructure: string): Observable<ApiResponse<ReleveMensuelView>> {
    return this.api.get<ApiResponse<ReleveMensuelView>>(`/argent/admin/releves/${mois}/${idStructure}`);
  }
  arreterMois(mois: string): Observable<ApiResponse<{ arretes: number }>> {
    return this.api.post<ApiResponse<{ arretes: number }>>(`/argent/admin/releves/${mois}/arreter`, {});
  }
  ajouterRegularisation(dto: AjouterRegularisationDto): Observable<ApiResponse<{ id: string }>> {
    return this.api.post<ApiResponse<{ id: string }>>('/argent/admin/regularisations', dto);
  }

  /** Les bilans (2026-12-31) : periode AAAA-MM, AAAA-T1 a AAAA-T4, ou AAAA. */
  bilans(periode: string): Observable<ApiResponse<BilanStructuresView>> {
    return this.api.get<ApiResponse<BilanStructuresView>>('/argent/admin/bilans', { periode });
  }
  bilanStructure(idStructure: string, periode: string): Observable<ApiResponse<BilanStructureView>> {
    return this.api.get<ApiResponse<BilanStructureView>>(`/argent/admin/bilans/${encodeURIComponent(idStructure)}`, { periode });
  }
}
