// shared/services/export-structure.service.ts — les donnees de la structure
// en CSV (lot C des parametres, 2026-12-15). Le responsable seul : l'API
// refuse les autres comptes.
import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { RubriqueExportStructure, RubriquesExportView } from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';
import { ApiResponse } from '../../core/models/api.model';

@Injectable({ providedIn: 'root' })
export class ExportStructureService {
  private api = inject(ApiService);

  rubriques(): Observable<ApiResponse<RubriquesExportView>> {
    return this.api.get<ApiResponse<RubriquesExportView>>('/export-structure');
  }

  /** Le fichier, avec ses en-tetes : son nom vient du serveur. */
  telecharger(rubrique: RubriqueExportStructure, periode?: { du: string; au: string }): Observable<HttpResponse<Blob>> {
    return this.api.getFichier(`/export-structure/${rubrique}`, periode);
  }
}
