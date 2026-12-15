// shared/services/appareils-personnel.service.ts — les appareils connectes du
// personnel (lot C des parametres, 2026-12-15). Le responsable seul : l'API
// refuse les autres comptes.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { AppareilsMembreView } from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';
import { ApiResponse } from '../../core/models/api.model';

@Injectable({ providedIn: 'root' })
export class AppareilsPersonnelService {
  private api = inject(ApiService);

  lire(): Observable<ApiResponse<AppareilsMembreView[]>> {
    return this.api.get<ApiResponse<AppareilsMembreView[]>>('/appareils-personnel');
  }

  fermerSession(idSession: string): Observable<ApiResponse<null>> {
    return this.api.delete<ApiResponse<null>>(`/appareils-personnel/sessions/${encodeURIComponent(idSession)}`);
  }

  deconnecter(idUtilisateur: string): Observable<ApiResponse<{ fermees: number }>> {
    return this.api.post<ApiResponse<{ fermees: number }>>(`/appareils-personnel/${encodeURIComponent(idUtilisateur)}/deconnecter`, {});
  }
}
