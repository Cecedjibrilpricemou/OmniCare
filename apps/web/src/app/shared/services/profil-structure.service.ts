// shared/services/profil-structure.service.ts — le profil de la structure
// (2026-12-05) : la fiche que son responsable lit et change. Le logo garde
// ses appels dans PaletteStructureService (/apparence/logo), qui met aussi a
// jour la barre laterale.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { CreerDemandeNomDto, DemandeNomView, ModifierProfilStructureDto, ProfilStructureView } from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';
import { ApiResponse } from '../../core/models/api.model';

@Injectable({ providedIn: 'root' })
export class ProfilStructureService {
  private api = inject(ApiService);

  lire(): Observable<ApiResponse<ProfilStructureView>> {
    return this.api.get<ApiResponse<ProfilStructureView>>('/profil-structure');
  }

  modifier(dto: ModifierProfilStructureDto): Observable<ApiResponse<ProfilStructureView>> {
    return this.api.put<ApiResponse<ProfilStructureView>>('/profil-structure', dto);
  }

  /** Le changement de nom (2026-12-31) : sa derniere demande, ou rien. */
  maDemandeNom(): Observable<ApiResponse<DemandeNomView | null>> {
    return this.api.get<ApiResponse<DemandeNomView | null>>('/profil-structure/demande-nom');
  }

  demanderChangementNom(dto: CreerDemandeNomDto): Observable<ApiResponse<DemandeNomView>> {
    return this.api.post<ApiResponse<DemandeNomView>>('/profil-structure/demande-nom', dto);
  }
}
