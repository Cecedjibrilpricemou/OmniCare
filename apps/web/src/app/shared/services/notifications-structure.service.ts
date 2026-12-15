// shared/services/notifications-structure.service.ts — ce que la structure
// recoit par courriel (lot B des parametres, 2026-12-15). Son responsable
// seul les lit et les change : l'API refuse les autres comptes.
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { NotificationsStructureDto, NotificationsStructureView } from '@baobaoheath/shared-types';

import { ApiService } from '../../core/services/api.service';
import { ApiResponse } from '../../core/models/api.model';

@Injectable({ providedIn: 'root' })
export class NotificationsStructureService {
  private api = inject(ApiService);

  lire(): Observable<ApiResponse<NotificationsStructureView>> {
    return this.api.get<ApiResponse<NotificationsStructureView>>('/notifications-structure');
  }

  modifier(dto: NotificationsStructureDto): Observable<ApiResponse<NotificationsStructureView>> {
    return this.api.put<ApiResponse<NotificationsStructureView>>('/notifications-structure', dto);
  }
}
