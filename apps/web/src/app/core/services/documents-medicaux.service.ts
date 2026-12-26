// core/services/documents-medicaux.service.ts
// A3 — documents de l'hopital : compte rendu de sortie, certificat, arret de travail.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { CreerDocumentMedicalDto, DocumentMedicalView } from '@baobaoheath/shared-types';
import { ApiService } from './api.service';
import { ApiResponse } from '../models/api.model';
import { environment } from '../../../environments/environment';

/** Le contexte d'un document : une hospitalisation, une visite ou une consultation. */
export type ContexteDocument = { idSejour: string } | { idEpisode: string } | { idConsultation: string };

@Injectable({ providedIn: 'root' })
export class DocumentsMedicauxService {
  private api = inject(ApiService);

  documentsDu(contexte: ContexteDocument): Observable<ApiResponse<DocumentMedicalView[]>> {
    return this.api.get<ApiResponse<DocumentMedicalView[]>>('/documents-medicaux', contexte as Record<string, string>);
  }

  creer(dto: CreerDocumentMedicalDto): Observable<ApiResponse<DocumentMedicalView>> {
    return this.api.post<ApiResponse<DocumentMedicalView>>('/documents-medicaux', dto);
  }

  annuler(id: string, motif: string): Observable<ApiResponse<DocumentMedicalView>> {
    return this.api.post<ApiResponse<DocumentMedicalView>>(`/documents-medicaux/${id}/annuler`, { motif });
  }

  mesDocuments(): Observable<ApiResponse<DocumentMedicalView[]>> {
    return this.api.get<ApiResponse<DocumentMedicalView[]>>('/documents-medicaux/mes-documents');
  }

  /** Le document imprimable : page HTML servie par l'API (les cookies de session suivent). */
  ouvrir(id: string): void {
    window.open(`${environment.apiUrl}/documents-medicaux/${id}/document`, '_blank', 'noopener');
  }
}
