// core/services/hospitalisation.service.ts — l'hospitalisation (l'argent des
// cliniques, lot 7a, 2026-12-04).
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { ApiResponse, HospitaliserDto, InstallerSejourDto, SejourView, SortieSejourDto } from '@baobaoheath/shared-types';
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
}
