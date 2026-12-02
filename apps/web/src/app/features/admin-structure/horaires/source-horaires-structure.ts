// Les horaires d'une clinique ou d'un laboratoire (2026-12-02) : la page des
// pharmacies, avec la source et les textes de la structure.
import { inject } from '@angular/core';
import type { ApiResponse, DefinirHorairesDto, HorairesOfficineView } from '@baobaoheath/shared-types';
import { ApiService } from '../../../core/services/api.service';
import type { SourceHoraires } from '../../pharmacien/horaires/horaires.component';

export function sourceHorairesStructure(): SourceHoraires {
  const api = inject(ApiService);
  return {
    lire: () => api.get<ApiResponse<HorairesOfficineView>>('/admin-structure/mes-horaires'),
    definir: (dto: DefinirHorairesDto) => api.put<ApiResponse<HorairesOfficineView>>('/admin-structure/mes-horaires', dto),
    textes: {
      espace: 'ADMIN_STRUCTURE.POSITION.ESPACE',
      sous: 'ADMIN_STRUCTURE.HORAIRES.SUB',
      note: 'ADMIN_STRUCTURE.HORAIRES.NOTE',
    },
  };
}
