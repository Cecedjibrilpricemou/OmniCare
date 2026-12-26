// core/services/maternite.service.ts — A4 : la maternite.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  AjouterVisitePrenataleDto, EnregistrerAccouchementDto, GrossesseResumeView, GrossesseView, OuvrirGrossesseDto,
} from '@baobaoheath/shared-types';
import { ApiService } from './api.service';
import { ApiResponse } from '../models/api.model';

@Injectable({ providedIn: 'root' })
export class MaterniteService {
  private api = inject(ApiService);

  grossesses(): Observable<ApiResponse<GrossesseResumeView[]>> {
    return this.api.get<ApiResponse<GrossesseResumeView[]>>('/maternite/grossesses');
  }
  dossier(id: string): Observable<ApiResponse<GrossesseView>> {
    return this.api.get<ApiResponse<GrossesseView>>(`/maternite/grossesses/${id}`);
  }
  ouvrir(dto: OuvrirGrossesseDto): Observable<ApiResponse<GrossesseView>> {
    return this.api.post<ApiResponse<GrossesseView>>('/maternite/grossesses', dto);
  }
  ajouterVisite(id: string, dto: AjouterVisitePrenataleDto): Observable<ApiResponse<GrossesseView>> {
    return this.api.post<ApiResponse<GrossesseView>>(`/maternite/grossesses/${id}/visites`, dto);
  }
  accouchement(id: string, dto: EnregistrerAccouchementDto): Observable<ApiResponse<GrossesseView>> {
    return this.api.post<ApiResponse<GrossesseView>>(`/maternite/grossesses/${id}/accouchement`, dto);
  }
  interrompre(id: string, motif: string): Observable<ApiResponse<GrossesseView>> {
    return this.api.post<ApiResponse<GrossesseView>>(`/maternite/grossesses/${id}/interrompre`, { motif });
  }
  mesGrossesses(): Observable<ApiResponse<GrossesseView[]>> {
    return this.api.get<ApiResponse<GrossesseView[]>>('/maternite/mes-grossesses');
  }
}
