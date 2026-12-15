// shared/services/entete-documents.service.ts — l'en-tete des documents
// imprimes (lot C des parametres, 2026-12-15). Le responsable seul : l'API
// refuse les autres comptes.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { EnteteDocumentsDto, EnteteDocumentsView } from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';
import { ApiResponse } from '../../core/models/api.model';

@Injectable({ providedIn: 'root' })
export class EnteteDocumentsService {
  private api = inject(ApiService);

  lire(): Observable<ApiResponse<EnteteDocumentsView>> {
    return this.api.get<ApiResponse<EnteteDocumentsView>>('/entete-documents');
  }

  modifier(dto: EnteteDocumentsDto): Observable<ApiResponse<EnteteDocumentsView>> {
    return this.api.put<ApiResponse<EnteteDocumentsView>>('/entete-documents', dto);
  }
}
