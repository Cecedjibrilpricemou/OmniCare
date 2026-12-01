// EF-11-01 : la page « Ma position » des pharmacies, pour une clinique ou un
// laboratoire. Seules la source et les textes changent.
import { inject } from '@angular/core';
import type { ApiResponse, DefinirPositionDto, PositionOfficineView } from '@baobaoheath/shared-types';
import { ApiService } from '../../../core/services/api.service';
import type { SourcePosition } from '../../pharmacien/position/position.component';

export function sourcePositionStructure(): SourcePosition {
  const api = inject(ApiService);
  return {
    lire: () => api.get<ApiResponse<PositionOfficineView>>('/admin-structure/ma-position'),
    definir: (dto: DefinirPositionDto) => api.put<ApiResponse<PositionOfficineView>>('/admin-structure/ma-position', dto),
    textes: {
      espace: 'ADMIN_STRUCTURE.POSITION.ESPACE',
      sous: 'ADMIN_STRUCTURE.POSITION.SUB',
      aria: 'ADMIN_STRUCTURE.POSITION.CARTE_ARIA',
      aide: 'ADMIN_STRUCTURE.POSITION.AIDE_CARTE',
    },
  };
}
